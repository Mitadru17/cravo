"""Import an official dated AGMARKNET CSV into the local wholesale feed."""

import argparse

from cravo.config import SessionLocal
from cravo.market_prices import import_mandi

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv")
    parser.add_argument("--city", required=True)
    parser.add_argument("--district", required=True)
    options = parser.parse_args()
    with SessionLocal.begin() as db:
        print(
            f"Recorded {import_mandi(db, options.csv, options.city, options.district)} wholesale observations"
        )
