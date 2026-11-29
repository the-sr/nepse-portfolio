import logging
import os
import tempfile
import threading
from datetime import datetime, timezone

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import accuracy_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from .config import ACTIONS, FEATURES, MIN_TRAIN_ROWS, MODEL_PATH
from .features import training_frame

logger = logging.getLogger(__name__)


class Recommender:
    def __init__(self):
        self.bundle = None
        self._lock = threading.Lock()
        self.training = False
        self.last_error = None
        self.load()

    def load(self):
        with self._lock:
            try:
                if os.path.exists(MODEL_PATH):
                    self.bundle = joblib.load(MODEL_PATH)
                    self.last_error = None
            except Exception as exc:  # noqa: BLE001
                self.bundle = None
                self.last_error = f"Could not load model: {exc}"
                logger.warning("Could not load model from %s: %s", MODEL_PATH, exc)

    @property
    def loaded(self) -> bool:
        return self.bundle is not None

    def needs_training(self, max_age_hours: float) -> bool:
        if not self.bundle:
            return True

        trained_at = self.bundle.get("trained_at")
        if not trained_at:
            return True

        try:
            trained = datetime.fromisoformat(str(trained_at))
            if trained.tzinfo is None:
                trained = trained.replace(tzinfo=timezone.utc)
            age_hours = (datetime.now(timezone.utc) - trained).total_seconds() / 3600
            return age_hours >= max_age_hours
        except (TypeError, ValueError):
            return True

    def metadata(self) -> dict:
        if not self.bundle:
            return {
                "loaded": False,
                "modelVersion": None,
                "samples": 0,
                "accuracy": None,
                "training": self.training,
                "lastError": self.last_error,
            }
        return {
            "loaded": True,
            "modelVersion": self.bundle.get("version"),
            "trainedAt": self.bundle.get("trained_at"),
            "samples": self.bundle.get("samples"),
            "accuracy": self.bundle.get("accuracy"),
            "features": FEATURES,
            "classes": ACTIONS,
            "featureImportance": self.bundle.get("feature_importance", {}),
            "training": self.training,
            "lastError": self.last_error,
        }

    def _save(self, bundle: dict) -> None:
        model_dir = os.path.dirname(MODEL_PATH) or "."
        os.makedirs(model_dir, exist_ok=True)
        fd, temp_path = tempfile.mkstemp(prefix="recommender-", suffix=".joblib", dir=model_dir)
        os.close(fd)
        try:
            joblib.dump(bundle, temp_path)
            os.replace(temp_path, MODEL_PATH)
        finally:
            if os.path.exists(temp_path):
                os.remove(temp_path)

    def train(self, prices: pd.DataFrame) -> dict:
        with self._lock:
            self.training = True
            self.last_error = None
            try:
                data = training_frame(prices)
                if len(data) < MIN_TRAIN_ROWS:
                    raise ValueError(
                        f"Not enough training rows ({len(data)}); need at least {MIN_TRAIN_ROWS}"
                    )
                if data["label"].nunique() < 2:
                    raise ValueError("Training data contains only one label")

                X = data[FEATURES]
                y = data["label"]
                split = int(len(data) * 0.8)
                X_train, X_test = X.iloc[:split], X.iloc[split:]
                y_train, y_test = y.iloc[:split], y.iloc[split:]

                pipeline = Pipeline([
                    ("scaler", StandardScaler()),
                    ("model", RandomForestClassifier(
                        n_estimators=250,
                        max_depth=7,
                        min_samples_leaf=15,
                        class_weight="balanced_subsample",
                        random_state=42,
                        n_jobs=-1,
                    )),
                ])
                pipeline.fit(X_train, y_train)
                predictions = pipeline.predict(X_test)
                accuracy = float(accuracy_score(y_test, predictions)) if len(y_test) else 0.0

                importances = pipeline.named_steps["model"].feature_importances_
                version = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")
                new_bundle = {
                    "pipeline": pipeline,
                    "version": version,
                    "trained_at": datetime.now(timezone.utc).isoformat(),
                    "samples": int(len(data)),
                    "accuracy": round(accuracy, 4),
                    "feature_importance": {
                        name: round(float(value), 4) for name, value in zip(FEATURES, importances)
                    },
                }

                self._save(new_bundle)
                self.bundle = new_bundle
                logger.info(
                    "Trained model %s on %s samples (accuracy %.4f)",
                    version,
                    new_bundle["samples"],
                    new_bundle["accuracy"],
                )
                return self.metadata()
            except Exception as exc:
                self.last_error = str(exc)
                raise
            finally:
                self.training = False

    def predict(self, features: pd.Series) -> dict:
        if not self.bundle:
            raise RuntimeError("Model is not trained yet")

        pipeline = self.bundle["pipeline"]
        row = pd.DataFrame([features[FEATURES].astype(float).to_dict()])
        probabilities = pipeline.predict_proba(row)[0]
        classes = list(pipeline.named_steps["model"].classes_)

        by_action = {}
        for index, probability in zip(classes, probabilities):
            by_action[ACTIONS[int(index)]] = round(float(probability), 4)

        best_index = int(np.argmax(probabilities))
        best_class = int(classes[best_index])
        action = ACTIONS[best_class]
        confidence = float(probabilities[best_index])

        return {
            "action": action,
            "confidence": round(confidence, 4),
            "probabilities": by_action,
            "confidenceGap": round(float(sorted(probabilities)[-1] - sorted(probabilities)[-2]), 4)
            if len(probabilities) > 1 else 0.0,
        }
