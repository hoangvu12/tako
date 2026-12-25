package io.github.hoangvu12.tako.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.Arrays;
import java.util.Collections;
import java.util.Map;
import org.junit.Test;

public class PhoneNotificationsReadTest {

    @Test
    public void aReadClearsItsConversationUpToTheNewestLineShown() {
        assertTrue(PhoneNotifications.readClears("t1", Arrays.asList("n1", "n2"), "t1", "n2"));
    }

    @Test
    public void aReadClearsItsConversationWhenTheNewestLineNeverArrivedOrCameEarly() {
        assertTrue(PhoneNotifications.readClears("t1", Arrays.asList("n1", "n2"), "t1", "n1"));
    }

    @Test
    public void aReadNamesEachLineOrOnlyTheNewest() {
        assertEquals(Arrays.asList("n1", "n2"), PhoneNotifications.readIds(Map.of("id", "n2", "ids", "n1,n2")));
        assertEquals(Collections.singletonList("n2"), PhoneNotifications.readIds(Collections.singletonMap("id", "n2")));
    }

    @Test
    public void aReadLeavesANewerLineAndOtherConversations() {
        assertFalse(PhoneNotifications.readClears("t1", Arrays.asList("n1", "n2"), "t1", "n3"));
        assertFalse(PhoneNotifications.readClears("t1", Arrays.asList("n1", "n2"), "t2", "n2"));
        assertFalse(PhoneNotifications.readClears("t1", Collections.singletonList(""), "t1", null));
    }
}
