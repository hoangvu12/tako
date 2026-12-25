package io.github.hoangvu12.tako.mobile;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertSame;
import static org.junit.Assert.assertTrue;

import java.net.HttpURLConnection;
import java.net.URL;
import org.junit.Test;

public class ActiveCallTest {

    private static HttpURLConnection connection() throws Exception {
        return (HttpURLConnection) new URL("http://127.0.0.1:1/").openConnection();
    }

    @Test
    public void aCallCancelledBeforeItsConnectionOpensNeverReads() throws Exception {
        ActiveCall call = new ActiveCall();
        assertNull(call.cancel());
        assertFalse(call.startReading(connection()));
    }

    @Test
    public void cancellingAReadingCallStopsItsThreadAndHandsBackItsConnection() throws Exception {
        ActiveCall call = new ActiveCall();
        HttpURLConnection conn = connection();
        assertTrue(call.startReading(conn));
        assertSame(conn, call.cancel());
        assertTrue(Thread.interrupted());
    }

    @Test
    public void cancellingAFinishedCallLeavesItsThreadAlone() throws Exception {
        ActiveCall call = new ActiveCall();
        call.startReading(connection());
        call.doneReading();
        call.cancel();
        assertFalse(Thread.interrupted());
    }
}
