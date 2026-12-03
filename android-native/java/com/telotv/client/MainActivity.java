package com.telotv.client;

import android.content.res.Configuration;
import android.os.Bundle;

import androidx.annotation.NonNull;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(TeloExoPlayerPlugin.class);
        super.onCreate(savedInstanceState);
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
