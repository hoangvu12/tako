package io.github.hoangvu12.tako.mobile;

import androidx.annotation.NonNull;
import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;

/**
 * Data-only Tako pushes (data.tako = "1") are drawn by the app (PhoneNotifications) so they stack per conversation;
 * the rest, and the token, go through Capacitor's push plugin as before.
 */
public class TakoMessagingService extends MessagingService {

    @Override
    public void onMessageReceived(@NonNull RemoteMessage message) {
        if (message.getNotification() == null && PhoneNotifications.isTako(message.getData())) {
            try {
                PhoneNotifications.show(this, message.getData());
            } catch (RuntimeException ignored) {}
        }
        super.onMessageReceived(message);
    }
}
