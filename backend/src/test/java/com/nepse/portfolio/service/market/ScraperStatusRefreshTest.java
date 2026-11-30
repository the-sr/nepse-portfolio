package com.nepse.portfolio.service.market;

import com.nepse.portfolio.dto.MarketDtos.MarketStatusDto;
import com.nepse.portfolio.repository.PriceHistoryRepository;
import com.nepse.portfolio.repository.ScrapeRunRepository;
import com.nepse.portfolio.repository.StockRepository;
import com.nepse.portfolio.service.alert.AlertService;
import com.nepse.portfolio.utils.nepse.NepseApiClient;
import com.nepse.portfolio.utils.scraper.MarketDataProvider;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.transaction.PlatformTransactionManager;

import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class ScraperStatusRefreshTest {

    private ScraperServiceImpl service(NepseApiClient api, StreamService stream,
                                       MarketCalendarService calendar, String from, String to) {
        return new ScraperServiceImpl(
                List.<MarketDataProvider>of(),
                mock(StockRepository.class),
                mock(PriceHistoryRepository.class),
                mock(ScrapeRunRepository.class),
                mock(AlertService.class),
                stream,
                mock(PlatformTransactionManager.class),
                api,
                calendar,
                true,
                "Asia/Kathmandu",
                from,
                to,
                "nepse");
    }

    private MarketStatusDto captured(StreamService stream) {
        ArgumentCaptor<MarketStatusDto> captor = ArgumentCaptor.forClass(MarketStatusDto.class);
        verify(stream, times(1)).broadcastMarketStatus(captor.capture());
        return captor.getValue();
    }

    @Test
    void insideWindowUsesNepseVerdictAndBroadcastsIt() {
        NepseApiClient api = mock(NepseApiClient.class);
        StreamService stream = mock(StreamService.class);
        MarketCalendarService calendar = mock(MarketCalendarService.class);
        when(api.fetchMarketStatus()).thenReturn(Optional.of(
                new NepseApiClient.MarketOpen(true, "2026-11-30T11:18:59")));

        service(api, stream, calendar, "00:00", "23:59").refreshMarketStatus();

        MarketStatusDto status = captured(stream);
        assertThat(status.open()).isTrue();
        assertThat(status.source()).isEqualTo("API");
        assertThat(status.businessDate()).isEqualTo("2026-11-30T11:18:59");
        assertThat(status.fetchedAt()).isNotNull();
        verify(api, times(1)).fetchMarketStatus();
        verifyNoInteractions(calendar);
    }

    @Test
    void outsideWindowDoesNotCallNepseAndPublishesClosed() {
        NepseApiClient api = mock(NepseApiClient.class);
        StreamService stream = mock(StreamService.class);
        MarketCalendarService calendar = mock(MarketCalendarService.class);

        // An inverted window is never inside, whatever the wall clock says.
        service(api, stream, calendar, "23:59", "00:00").refreshMarketStatus();

        MarketStatusDto status = captured(stream);
        assertThat(status.open()).isFalse();
        assertThat(status.source()).isEqualTo("CALENDAR");
        assertThat(status.fetchedAt()).isNotNull();
        verifyNoInteractions(api, calendar);
    }

    @Test
    void statusReadsDoNotTriggerExtraNepseCalls() {
        NepseApiClient api = mock(NepseApiClient.class);
        StreamService stream = mock(StreamService.class);
        MarketCalendarService calendar = mock(MarketCalendarService.class);
        when(api.fetchMarketStatus()).thenReturn(Optional.of(
                new NepseApiClient.MarketOpen(true, "asOf")));
        ScraperServiceImpl service = service(api, stream, calendar, "00:00", "23:59");

        service.refreshMarketStatus();
        assertThat(service.publicStatus().get("marketStatus")).isNotNull();
        assertThat(service.publicStatus().get("marketStatus")).isNotNull();

        verify(api, times(1)).fetchMarketStatus();
        verify(stream, times(1)).broadcastMarketStatus(any());
    }
}
