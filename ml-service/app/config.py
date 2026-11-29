import os


def _env_bool(name: str, default: bool) -> bool:
    return os.getenv(name, str(default)).strip().lower() in {"1", "true", "yes", "on"}


DATABASE_URL = os.getenv(
    "DATABASE_URL",
    "postgresql://nepse:nepse@localhost:5432/nepse_portfolio",
)
MODEL_DIR = os.getenv("MODEL_DIR", "/app/models")
MODEL_PATH = os.path.join(MODEL_DIR, "recommender.joblib")
CORS_ORIGINS = os.getenv("CORS_ORIGINS", "*").split(",")

# Automatic training runs inside the ML service process. The model is global,
# so one worker serves every user instead of training per login.
AUTO_TRAIN = _env_bool("ML_AUTO_TRAIN", True)
MODEL_MAX_AGE_HOURS = max(0.0, float(os.getenv("ML_MODEL_MAX_AGE_HOURS", "24")))
TRAIN_CHECK_INTERVAL_SECONDS = max(30, int(os.getenv("ML_TRAIN_CHECK_INTERVAL_SECONDS", "300")))
MIN_TRAIN_ROWS = max(1, int(os.getenv("ML_MIN_TRAIN_ROWS", "200")))

ACTIONS = ["STRONG_SELL", "SELL", "HOLD", "BUY", "STRONG_BUY"]
FEATURES = [
    "sma_gap",
    "rsi14",
    "return_1d",
    "return_7d",
    "return_30d",
    "volatility_20d",
    "volume_ratio",
    "range_pct",
]
