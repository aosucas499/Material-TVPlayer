package com.telotv.client;

import android.content.res.Configuration;
import android.os.Bundle;

import androidx.activity.OnBackPressedCallback;
import androidx.annotation.NonNull;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private OnBackPressedCallback backCallback;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(TeloExoPlayerPlugin.class);
        super.onCreate(savedInstanceState);

        backCallback = new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                TeloExoPlayerPlugin plugin = TeloExoPlayerPlugin.getActiveInstance();
                if (plugin != null && plugin.handleFullscreenBackPress()) {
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
