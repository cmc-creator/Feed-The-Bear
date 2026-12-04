package com.feedthebear.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

/**
 * Loads the live site (capacitor.config.json server.url) and routes what
 * opens the app into it:
 *   - a tapped nearby notification   → app.html?spot=<id>
 *   - back from Google sign-in       → app.html#native-signin-done (firebase.js finishes)
 *   - a Feed The Bear link            → that page
 *   - a post shared from TikTok etc. → app.html?text=<shared text> (Add a spot reads it)
 */
public class MainActivity extends BridgeActivity {
    static final String EXTRA_SPOT = "ftb_spot";
    static volatile boolean inForeground = false;
    private static final String APP_URL = "https://www.feed-the-bear.com/app.html";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NearbyAlertsPlugin.class);
        registerPlugin(ContactPickerPlugin.class);
        registerPlugin(SpeechPlugin.class);
        registerPlugin(PlayBillingPlugin.class);
        registerPlugin(ShareSheetPlugin.class);
        super.onCreate(savedInstanceState);
        route(getIntent());
        // Geofences may have been cleared (reboot, update, or Play services reset).
        GeofenceStore.registerSaved(this);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        route(intent);
    }

    @Override
    public void onResume() {
        super.onResume();
        inForeground = true;
    }

    @Override
    public void onPause() {
        inForeground = false;
        super.onPause();
    }

    private void load(String url) {
        if (getBridge() != null) getBridge().getWebView().loadUrl(url);
    }

    private void route(Intent intent) {
        if (intent == null) return;
        String spot = intent.getStringExtra(EXTRA_SPOT);
        if (spot != null && !spot.isEmpty()) {
            intent.removeExtra(EXTRA_SPOT);
            load(APP_URL + "?spot=" + Uri.encode(spot));
            return;
        }
        if (Intent.ACTION_SEND.equals(intent.getAction())) {
            String text = intent.getStringExtra(Intent.EXTRA_TEXT);
            String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
            intent.setAction(null);
            if (text != null && !text.isEmpty()) {
                // The subject is the page's title - without it a website
                // share arrived nameless and the form opened as
                // "Shared Place".
                String url = APP_URL + "?text=" + Uri.encode(text.length() > 8000 ? text.substring(0, 8000) : text);
                if (subject != null && !subject.isEmpty()) url += "&title=" + Uri.encode(subject);
                load(url);
            }
            return;
        }
        Uri data = intent.getData();
        if (data == null) return;
        intent.setData(null);
        if ("com.feedthebear.app".equals(data.getScheme()) && "signin".equals(data.getHost())) {
            // Signed in with Google in Chrome; firebase.js finishes with its saved verifier.
            load(APP_URL + "#native-signin-done");
        } else if ("https".equals(data.getScheme()) && "www.feed-the-bear.com".equals(data.getHost())) {
            load(data.toString());
        }
    }
}
