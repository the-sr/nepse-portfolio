from datetime import datetime, timedelta, timezone

import numpy as np
import pandas as pd
import pytest

from app import model as model_module
from app.model import Recommender


def synthetic_prices(days: int = 360) -> pd.DataFrame:
    rng = np.random.default_rng(11)
    x = np.arange(days)
    close = 500 + np.sin(x / 9) * 45 + x * 0.15 + rng.normal(0, 3, days)
    return pd.DataFrame({
        "symbol": ["TEST"] * days,
        "trade_date": pd.date_range("2025-01-01", periods=days, freq="D"),
        "open_price": close - 1,
        "high_price": close + 3,
        "low_price": close - 3,
        "close_price": close,
        "volume": rng.integers(1000, 5000, days),
    })


def test_needs_training_without_model(tmp_path, monkeypatch):
    monkeypatch.setattr(model_module, "MODEL_PATH", str(tmp_path / "recommender.joblib"))
    recommender = Recommender()

    assert recommender.needs_training(24)


def test_needs_training_respects_model_age(tmp_path, monkeypatch):
    monkeypatch.setattr(model_module, "MODEL_PATH", str(tmp_path / "recommender.joblib"))
    recommender = Recommender()

    recommender.bundle = {"trained_at": datetime.now(timezone.utc).isoformat()}
    assert not recommender.needs_training(24)

    stale = datetime.now(timezone.utc) - timedelta(hours=25)
    recommender.bundle = {"trained_at": stale.isoformat()}
    assert recommender.needs_training(24)

    recommender.bundle = {"trained_at": "not-a-date"}
    assert recommender.needs_training(24)


def test_atomic_save_keeps_existing_model_when_dump_fails(tmp_path, monkeypatch):
    path = tmp_path / "recommender.joblib"
    path.write_bytes(b"existing")
    monkeypatch.setattr(model_module, "MODEL_PATH", str(path))
    recommender = Recommender()

    def broken_dump(bundle, target):  # noqa: ARG001
        raise RuntimeError("dump failed")

    monkeypatch.setattr(model_module.joblib, "dump", broken_dump)

    with pytest.raises(RuntimeError):
        recommender._save({"pipeline": None})

    assert path.read_bytes() == b"existing"
    assert list(tmp_path.glob("recommender-*.joblib")) == []


def test_train_saves_reusable_model(tmp_path, monkeypatch):
    path = tmp_path / "recommender.joblib"
    monkeypatch.setattr(model_module, "MODEL_PATH", str(path))
    recommender = Recommender()

    metadata = recommender.train(synthetic_prices())

    assert metadata["loaded"] is True
    assert metadata["samples"] > 0
    assert path.exists()

    reloaded = Recommender()
    assert reloaded.loaded
    assert reloaded.bundle["version"] == metadata["modelVersion"]
