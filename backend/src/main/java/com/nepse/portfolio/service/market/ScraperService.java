package com.nepse.portfolio.service.market;

import java.util.Map;

public interface ScraperService {
    Map<String, Object> scrape(boolean force);

    /** Refresh the market-status snapshot on the same cadence as live quotes. */
    void refreshMarketStatus();

    boolean isMarketOpen();
    Map<String, Object> status(String message);

    /** Small, clean payload for logged-in users: verdict, business date and
     *  the last feed result — enough for a UI status pill, no internals. */
    Map<String, Object> publicStatus();
}
