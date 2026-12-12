package com.telotv.client;

import android.content.res.Configuration;
import android.os.Bundle;
import android.view.KeyEvent;
import android.webkit.WebView;

import androidx.activity.OnBackPressedCallback;
import androidx.annotation.NonNull;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private OnBackPressedCallback backCallback;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(TeloExoPlayerPlugin.class);
        super.onCreate(savedInstanceState);

        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            webView.setFocusable(true);
            webView.setFocusableInTouchMode(true);
            webView.requestFocus();
        }

        backCallback = new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                TeloExoPlayerPlugin plugin = TeloExoPlayerPlugin.getActiveInstance();
                if (plugin != null && plugin.handleBackPressWithTvAwareness()) {
                    return;
                }
                setEnabled(false);
                getOnBackPressedDispatcher().onBackPressed();
                setEnabled(true);
            }
        };
        getOnBackPressedDispatcher().addCallback(this, backCallback);
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (event.getAction() == KeyEvent.ACTION_DOWN) {
            TeloExoPlayerPlugin plugin = TeloExoPlayerPlugin.getActiveInstance();
            if (plugin != null && plugin.handleHardwareRemoteKey(event.getKeyCode())) {
                return true;
            }
        }
        return super.dispatchKeyEvent(event);
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        TeloExoPlayerPlugin plugin = TeloExoPlayerPlugin.getActiveInstance();
        if (plugin != null) {
            plugin.handleUserLeaveHint();
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            if (webView != null && !webView.hasFocus()) {
                webView.requestFocus();
            }
            TeloExoPlayerPlugin plugin = TeloExoPlayerPlugin.getActiveInstance();
            if (plugin != null) {
                plugin.reapplyWindowState();
            }
        }
    }

    @Override
    public void onPictureInPictureModeChanged(
        boolean isInPictureInPictureMode,
        @NonNull Configuration newConfig
    ) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig);
        TeloExoPlayerPlugin plugin = TeloExoPlayerPlugin.getActiveInstance();
        if (plugin != null) {
            plugin.handlePictureInPictureChanged(isInPictureInPictureMode);
        }
    }
}
