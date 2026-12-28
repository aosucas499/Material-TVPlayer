package com.telotv.client;

import android.app.Activity;
import android.app.PictureInPictureParams;
import android.app.UiModeManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.util.DisplayMetrics;
import android.util.Rational;
import android.view.KeyEvent;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebView;
import android.widget.FrameLayout;

import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.PlaybackParameters;
import androidx.media3.common.Player;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.TrackSelectionParameters;
import androidx.media3.common.Tracks;
import androidx.media3.common.VideoSize;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.HttpDataSource;
import androidx.media3.datasource.okhttp.OkHttpDataSource;
import androidx.media3.exoplayer.DecoderCounters;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.exoplayer.upstream.DefaultBandwidthMeter;
import androidx.media3.extractor.DefaultExtractorsFactory;
import androidx.media3.extractor.ts.DefaultTsPayloadReaderFactory;
import androidx.media3.ui.AspectRatioFrameLayout;
import androidx.media3.ui.PlayerView;

import com.burgstaller.okhttp.AuthenticationCacheInterceptor;
import com.burgstaller.okhttp.CachingAuthenticatorDecorator;
import com.burgstaller.okhttp.DefaultRequestCacheKeyProvider;
import com.burgstaller.okhttp.DispatchingAuthenticator;
import com.burgstaller.okhttp.basic.BasicAuthenticator;
import com.burgstaller.okhttp.digest.CachingAuthenticator;
import com.burgstaller.okhttp.digest.Credentials;
import com.burgstaller.okhttp.digest.DigestAuthenticator;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import io.github.anilbeesetti.nextlib.media3ext.ffdecoder.NextRenderersFactory;

import org.videolan.libvlc.LibVLC;
import org.videolan.libvlc.Media;
import org.videolan.libvlc.MediaPlayer;
import org.videolan.libvlc.interfaces.IMedia;
import org.videolan.libvlc.util.VLCVideoLayout;

import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

@UnstableApi
@CapacitorPlugin(name = "TeloExoPlayer")
public class TeloExoPlayerPlugin extends Plugin {

    private static WeakReference<TeloExoPlayerPlugin> activeInstanceRef = new WeakReference<>(null);

    public static TeloExoPlayerPlugin getActiveInstance() {
        return activeInstanceRef.get();
    }

    public static void dispatchNotificationAction(String action) {
        TeloExoPlayerPlugin plugin = getActiveInstance();
        if (plugin != null) {
            plugin.handleNotificationAction(action);
        }
    }

    private ExoPlayer exoPlayer;
    private PlayerView playerView;
    private LibVLC libVlc;
    private MediaPlayer vlcPlayer;
    private VLCVideoLayout vlcVideoLayout;
    private FrameLayout backdropContainer;
    private DefaultBandwidthMeter bandwidthMeter;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService imageExecutor = Executors.newFixedThreadPool(3);

    private int backdropColor = Color.parseColor("#0F1115");
    private String lastAuthKey = "";
    private final Map<String, CachingAuthenticator> authCache = new ConcurrentHashMap<>();
    private OkHttpClient cachedHttpClient;

    private String currentStreamUrl = "";
    private String currentUsername = "";
    private String currentPassword = "";
    private String currentMimeHint = "mpegts";
    private float currentVolume = 0.9f;
    private boolean currentMuted = false;
    private boolean retriedSoftwareRenderers = false;
    private boolean retriedHttpCompatible = false;
    private boolean preferExtensionSession = false;

    private String currentEngine = "exoplayer";
    private String currentExitBehavior = "pip";
    private boolean vlcPlaying = false;
    private boolean vlcBuffering = false;
    private boolean vlcPaused = false;
    private boolean vlcTracksEmitted = false;
    private String vlcAspectMode = "contain";

    private boolean pipAllowed = true;
    private boolean isInPipMode = false;
    private boolean audioOnlyMode = false;
    private boolean allowBackgroundAudio = false;
    private boolean foregroundServiceRunning = false;
    private boolean fullscreenActive = false;
    private boolean uiOverlayOpen = false;
    private int currentBufferMs = 0;
    private String currentHwAccel = "automatic";
    private String requestedOrientation = "landscape";
    private float desiredBrightness = -1f;
    private int videoWidth = 16;
    private int videoHeight = 9;
    private String channelTitle = "TeloTV";
    private String channelSubtitle = "En directo";

    private double lastBoundX = 0;
    private double lastBoundY = 0;
    private double lastBoundW = 0;
    private double lastBoundH = 0;
    private boolean lastBoundVisible = true;

    private boolean statsEnabled = false;

    private final Runnable statsRunnable = new Runnable() {
        @Override
        public void run() {
            if (statsEnabled && isAnyPlayerActive()) {
                emitStats();
                mainHandler.postDelayed(this, 1000);
            }
        }
    };

    private final Runnable vlcBufferingWatchdog = new Runnable() {
        @Override
        public void run() {
            if (vlcPlayer == null) return;
            if (vlcBuffering && !vlcPaused && vlcPlayer.isPlaying()) {
                vlcBuffering = false;
                vlcPlaying = true;
                emitVlcState("ready", true);
                JSObject playEvt = new JSObject();
                playEvt.put("isPlaying", true);
                notifyListeners("playingChanged", playEvt);
                return;
            }
            if (vlcBuffering) {
                mainHandler.postDelayed(this, 600);
            }
        }
    };

    private boolean isAnyPlayerActive() {
        return exoPlayer != null || vlcPlayer != null;
    }

    private boolean isAnyPlayerPlaying() {
        if (exoPlayer != null) return exoPlayer.getPlayWhenReady();
        if (vlcPlayer != null) return vlcPlaying && !vlcPaused;
        return false;
    }

    private boolean isAnyPlayerBuffering() {
        if (exoPlayer != null) return exoPlayer.getPlaybackState() == Player.STATE_BUFFERING;
        if (vlcPlayer != null) return vlcBuffering;
        return false;
    }

    @Override
    public void load() {
        super.load();
        activeInstanceRef = new WeakReference<>(this);
    }

    private synchronized OkHttpClient getHttpClient(String username, String password) {
        String safeUser = username != null ? username : "";
        String safePass = password != null ? password : "";
        String key = safeUser + "\u0000" + safePass;
        if (cachedHttpClient != null && key.equals(lastAuthKey)) {
            return cachedHttpClient;
        }
        lastAuthKey = key;
        authCache.clear();

        OkHttpClient.Builder builder = new OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(25, TimeUnit.SECONDS)
            .followRedirects(true);

        if (!safeUser.isEmpty()) {
            Credentials credentials = new Credentials(safeUser, safePass);
            DispatchingAuthenticator authenticator = new DispatchingAuthenticator.Builder()
                .with("digest", new DigestAuthenticator(credentials))
                .with("basic", new BasicAuthenticator(credentials))
                .build();
            builder
                .authenticator(new CachingAuthenticatorDecorator(authenticator, authCache))
                .addInterceptor(new AuthenticationCacheInterceptor(authCache, new DefaultRequestCacheKeyProvider()));
        }

        cachedHttpClient = builder.build();
        return cachedHttpClient;
    }

    private synchronized void resetHttpAuthCache() {
        authCache.clear();
        lastAuthKey = "";
        cachedHttpClient = null;
    }

    private String sanitizeCompatibleDvrUrl(String url, boolean hasCreds) {
        if (url == null || url.isEmpty()) return "";
        String rewritten = url.replace("/stream/dvrfile/", "/dvrfile/");
        if (!hasCreds || !rewritten.contains("/dvrfile/")) {
            return rewritten;
        }
        try {
            Uri uri = Uri.parse(rewritten);
            if (uri.getQueryParameter("ticket") == null) {
                return rewritten;
            }
            Uri.Builder builder = uri.buildUpon().clearQuery();
            for (String name : uri.getQueryParameterNames()) {
                if ("ticket".equalsIgnoreCase(name)) continue;
                for (String value : uri.getQueryParameters(name)) {
                    builder.appendQueryParameter(name, value);
                }
            }
            return builder.build().toString();
        } catch (Exception ignored) {
            return rewritten;
        }
    }

    private ViewGroup resolveRootContainer(WebView webView) {
        Activity activity = getActivity();
        if (activity != null) {
            View content = activity.findViewById(android.R.id.content);
            if (content instanceof ViewGroup) {
                return (ViewGroup) content;
            }
        }
        ViewParent parent = webView != null ? webView.getParent() : null;
        return parent instanceof ViewGroup ? (ViewGroup) parent : null;
    }

    private void syncWebViewBackground(WebView webView, int color) {
        if (webView == null) return;
        webView.setBackgroundColor(color);
        Activity activity = getActivity();
        View content = activity != null ? activity.findViewById(android.R.id.content) : null;
        ViewParent parent = webView.getParent();
        if (parent instanceof View && parent != content) {
            ((View) parent).setBackgroundColor(color);
        }
    }

    private void ensureBackdropAndPlayerView() {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return;
        ViewGroup root = resolveRootContainer(webView);
        if (root == null) return;

        if (backdropContainer == null) {
            backdropContainer = new FrameLayout(getContext());
            backdropContainer.setBackgroundColor(backdropColor);
            backdropContainer.setFocusable(false);
            backdropContainer.setFocusableInTouchMode(false);
            backdropContainer.setDescendantFocusability(ViewGroup.FOCUS_BLOCK_DESCENDANTS);
            backdropContainer.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            ));
            root.addView(backdropContainer, 0);
        }

        if (playerView == null) {
            LayoutInflater inflater = LayoutInflater.from(getContext());
            playerView = (PlayerView) inflater.inflate(R.layout.layout_exo_player, backdropContainer, false);
            playerView.setKeepScreenOn(true);
            playerView.setFocusable(false);
            playerView.setFocusableInTouchMode(false);
            backdropContainer.addView(playerView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            ));
        }

        if (vlcVideoLayout == null) {
            LayoutInflater inflater = LayoutInflater.from(getContext());
            vlcVideoLayout = (VLCVideoLayout) inflater.inflate(R.layout.layout_vlc_player, backdropContainer, false);
            vlcVideoLayout.setKeepScreenOn(true);
            vlcVideoLayout.setFocusable(false);
            vlcVideoLayout.setFocusableInTouchMode(false);
            backdropContainer.addView(vlcVideoLayout, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            ));
        }

        boolean usingVlc = "vlc".equals(currentEngine);
        playerView.setVisibility(usingVlc ? View.GONE : View.VISIBLE);
        vlcVideoLayout.setVisibility(usingVlc ? View.VISIBLE : View.GONE);

        backdropContainer.setBackgroundColor(audioOnlyMode ? backdropColor : Color.BLACK);
        backdropContainer.setVisibility(audioOnlyMode ? View.GONE : View.VISIBLE);
        syncWebViewBackground(webView, audioOnlyMode ? backdropColor : Color.TRANSPARENT);
        webView.setFocusable(true);
        webView.setFocusableInTouchMode(true);
        if (!webView.hasFocus()) {
            webView.requestFocus();
        }
    }

    private DefaultRenderersFactory buildRenderersFactory(boolean preferExtension) {
        int extensionMode;
        if ("disabled".equalsIgnoreCase(currentHwAccel)) {
            extensionMode = DefaultRenderersFactory.EXTENSION_RENDERER_MODE_PREFER;
        } else if ("enabled".equalsIgnoreCase(currentHwAccel)) {
            extensionMode = preferExtension
                ? DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON
                : DefaultRenderersFactory.EXTENSION_RENDERER_MODE_OFF;
        } else {
            // automatic: prefer platform MediaCodec, fall back to FFmpeg extension only for unsupported broadcast codecs (MP2/AC3)
            extensionMode = preferExtension
                ? DefaultRenderersFactory.EXTENSION_RENDERER_MODE_PREFER
                : DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON;
        }
        return new NextRenderersFactory(getContext())
            .setExtensionRendererMode(extensionMode)
            .setEnableDecoderFallback(true);
    }

    private void releaseExoOnly() {
        if (playerView != null) {
            playerView.setPlayer(null);
            playerView.setKeepScreenOn(false);
        }
        if (exoPlayer != null) {
            exoPlayer.release();
            exoPlayer = null;
        }
    }

    private void releaseVlcOnly() {
        mainHandler.removeCallbacks(vlcBufferingWatchdog);
        vlcPlaying = false;
        vlcBuffering = false;
        vlcPaused = false;
        vlcTracksEmitted = false;
        if (vlcPlayer != null) {
            try {
                vlcPlayer.setEventListener(null);
                vlcPlayer.stop();
                vlcPlayer.detachViews();
                vlcPlayer.release();
            } catch (Exception ignored) {
            }
            vlcPlayer = null;
        }
        if (libVlc != null) {
            try {
                libVlc.release();
            } catch (Exception ignored) {
            }
            libVlc = null;
        }
        if (vlcVideoLayout != null) {
            vlcVideoLayout.setKeepScreenOn(false);
        }
    }

    private void ensurePlayerInstance(String username, String password, boolean preferExtension) {
        releaseVlcOnly();
        releaseExoOnly();

        bandwidthMeter = new DefaultBandwidthMeter.Builder(getContext()).build();
        DefaultRenderersFactory renderersFactory = buildRenderersFactory(preferExtension);

        // Enforce strict Media3 invariant: maxBufferMs >= minBufferMs >= Math.max(playbackMs, rebufferMs)
        int minBufMs;
        int maxBufMs;
        int playBufMs;
        int rebufMs;
        if (currentBufferMs <= 0) {
            // Auto preset: balanced latency and Matroska A/V sync stability
            minBufMs = 2500;
            maxBufMs = 15000;
            playBufMs = 900;
            rebufMs = 1800;
        } else {
            minBufMs = Math.max(1500, currentBufferMs);
            maxBufMs = Math.max(minBufMs * 4, 12000);
            playBufMs = Math.min(minBufMs, Math.max(700, currentBufferMs / 2));
            rebufMs = Math.min(minBufMs, Math.max(1200, (int) (currentBufferMs * 0.8)));
        }

        DefaultLoadControl loadControl = new DefaultLoadControl.Builder()
            .setBufferDurationsMs(minBufMs, maxBufMs, playBufMs, rebufMs)
            .setPrioritizeTimeOverSizeThresholds(true)
            .build();

        OkHttpClient client = getHttpClient(username, password);
        OkHttpDataSource.Factory httpFactory = new OkHttpDataSource.Factory(client)
            .setUserAgent("TeloTV-Android/1.0");

        // Wait for clean IDR keyframes on MPEG-TS (pass/htsp) instead of decoding partial P/B frames
        DefaultExtractorsFactory extractorsFactory = new DefaultExtractorsFactory()
            .setTsExtractorFlags(DefaultTsPayloadReaderFactory.FLAG_DETECT_ACCESS_UNITS)
            .setTsExtractorTimestampSearchBytes(112800 * 5);

        DefaultMediaSourceFactory mediaSourceFactory = new DefaultMediaSourceFactory(getContext(), extractorsFactory)
            .setDataSourceFactory(httpFactory);

        AudioAttributes audioAttributes = new AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
            .build();

        exoPlayer = new ExoPlayer.Builder(getContext(), renderersFactory)
            .setLoadControl(loadControl)
            .setMediaSourceFactory(mediaSourceFactory)
            .setBandwidthMeter(bandwidthMeter)
            .setAudioAttributes(audioAttributes, true)
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .build();

        // Disable subtitles by default when tuning channels
        exoPlayer.setTrackSelectionParameters(
            exoPlayer.getTrackSelectionParameters()
                .buildUpon()
                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
                .clearOverridesOfType(C.TRACK_TYPE_TEXT)
                .build()
        );

        if (playerView != null) {
            playerView.setPlayer(exoPlayer);
        }

        exoPlayer.addListener(new Player.Listener() {
            @Override
            public void onPlaybackStateChanged(int playbackState) {
                emitState(playbackState);
                updateSystemPipParams();
                applyWindowModes();
            }

            @Override
            public void onIsPlayingChanged(boolean isPlaying) {
                JSObject data = new JSObject();
                data.put("isPlaying", isPlaying);
                notifyListeners("playingChanged", data);
                updateSystemPipParams();
                syncForegroundService();
                applyWindowModes();
            }

            @Override
            public void onVideoSizeChanged(@NonNull VideoSize videoSize) {
                if (videoSize.width > 0 && videoSize.height > 0) {
                    videoWidth = videoSize.width;
                    videoHeight = videoSize.height;
                    updateSystemPipParams();
                }
                JSObject data = new JSObject();
                data.put("width", videoSize.width);
                data.put("height", videoSize.height);
                notifyListeners("videoSize", data);
            }

            @Override
            public void onTracksChanged(@NonNull Tracks tracks) {
                emitTracks(tracks);
            }

            @Override
            public void onPlayerError(@NonNull PlaybackException error) {
                int httpCode = extractHttpStatusCode(error);
                if (!retriedHttpCompatible
                    && !currentStreamUrl.isEmpty()
                    && (error.errorCode == PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS
                        || httpCode == 400
                        || httpCode == 401
                        || httpCode == 416)) {
                    retriedHttpCompatible = true;
                    resetHttpAuthCache();
                    currentStreamUrl = sanitizeCompatibleDvrUrl(currentStreamUrl, !currentUsername.isEmpty());
                    preferExtensionSession = true;
                    mainHandler.post(() -> startPlaybackInternal(true));
                    return;
                }
                if (!retriedSoftwareRenderers && isDecoderError(error) && !currentStreamUrl.isEmpty()) {
                    retriedSoftwareRenderers = true;
                    preferExtensionSession = true;
                    mainHandler.post(() -> startPlaybackInternal(true));
                    return;
                }
                JSObject data = new JSObject();
                data.put("message", mapExoError(error, httpCode));
                data.put("code", error.errorCode);
                if (httpCode > 0) {
                    data.put("httpStatus", httpCode);
                }
                notifyListeners("playerError", data);
            }
        });
    }

    private int extractHttpStatusCode(Throwable throwable) {
        Throwable cursor = throwable;
        int depth = 0;
        while (cursor != null && depth < 8) {
            if (cursor instanceof HttpDataSource.InvalidResponseCodeException) {
                return ((HttpDataSource.InvalidResponseCodeException) cursor).responseCode;
            }
            cursor = cursor.getCause();
            depth++;
        }
        return -1;
    }

    private boolean isDecoderError(PlaybackException error) {
        int code = error.errorCode;
        if (code == PlaybackException.ERROR_CODE_DECODER_INIT_FAILED
            || code == PlaybackException.ERROR_CODE_DECODING_FAILED
            || code == PlaybackException.ERROR_CODE_DECODER_QUERY_FAILED
            || code == PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED
            || code == PlaybackException.ERROR_CODE_AUDIO_TRACK_INIT_FAILED
            || code == PlaybackException.ERROR_CODE_AUDIO_TRACK_WRITE_FAILED) {
            return true;
        }
        String msg = error.getMessage();
        Throwable cause = error.getCause();
        String causeMsg = cause != null ? cause.getMessage() : null;
        String combined = ((msg != null ? msg : "") + " " + (causeMsg != null ? causeMsg : "")).toLowerCase(Locale.ROOT);
        return combined.contains("decoder") || combined.contains("c2.") || combined.contains("mediacodec");
    }

    private String mapExoError(PlaybackException error, int httpCode) {
        Throwable cause = error.getCause();
        String detail = cause != null && cause.getMessage() != null ? cause.getMessage() : error.getMessage();
        int code = error.errorCode;
        if (httpCode == 400) {
            return "TVHeadend rechazó la solicitud de grabación (HTTP 400). Comprueba el enlace o permisos DVR.";
        }
        if (httpCode == 401 || (code == PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS && detail != null && detail.contains("401"))) {
            return "TVHeadend rechazó el acceso (HTTP 401). Verifica usuario y contraseña.";
        }
        if (httpCode == 403) {
            return "El usuario no tiene permisos en TVHeadend para ver esta grabación (HTTP 403).";
        }
        if (httpCode == 404) {
            return "TVHeadend no encontró el archivo de la grabación en disco (HTTP 404).";
        }
        if (httpCode == 416) {
            return "El servidor aún no permite este rango de lectura en la grabación (HTTP 416).";
        }
        if (code == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED ||
            code == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT) {
            return "No se pudo conectar al flujo en red local. Comprueba el Wi-Fi y la IP del servidor.";
        }
        if (detail != null && !detail.isEmpty()) {
            return "ExoPlayer no pudo reproducir este flujo: " + detail;
        }
        return "ExoPlayer encontró un error de reproducción (código " + code + ").";
    }

    private Rational computeSafePipAspectRatio() {
        int w = videoWidth > 0 ? videoWidth : 16;
        int h = videoHeight > 0 ? videoHeight : 9;
        double ratio = (double) w / (double) h;
        if (ratio < 0.45) return new Rational(9, 19);
        if (ratio > 2.35) return new Rational(21, 9);
        return new Rational(w, h);
    }

    public boolean shouldAutoEnterPip() {
        if (!"pip".equals(currentExitBehavior)) return false;
        Activity activity = getActivity();
        if (activity == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false;
        if (!activity.getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)) return false;
        return isAnyPlayerActive() && pipAllowed && !audioOnlyMode && isAnyPlayerPlaying();
    }

    private View getActiveVideoView() {
        return "vlc".equals(currentEngine) ? vlcVideoLayout : playerView;
    }

    private void updateSystemPipParams() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        Activity activity = getActivity();
        if (activity == null) return;
        if (!activity.getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)) return;

        try {
            PictureInPictureParams.Builder builder = new PictureInPictureParams.Builder()
                .setAspectRatio(computeSafePipAspectRatio());

            View activeView = getActiveVideoView();
            if (activeView != null && !audioOnlyMode && activeView.getWidth() > 0 && activeView.getHeight() > 0) {
                Rect hint = new Rect();
                activeView.getGlobalVisibleRect(hint);
                if (!hint.isEmpty()) {
                    builder.setSourceRectHint(hint);
                }
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                boolean autoEnter = shouldAutoEnterPip();
                builder.setAutoEnterEnabled(autoEnter);
                builder.setSeamlessResizeEnabled(true);
            }

            activity.setPictureInPictureParams(builder.build());
        } catch (Exception ignored) {
        }
    }

    public boolean isTvDevice() {
        Activity activity = getActivity();
        Context ctx = activity != null ? activity : getContext();
        if (ctx == null) return false;
        UiModeManager uiModeManager = (UiModeManager) ctx.getSystemService(Context.UI_MODE_SERVICE);
        if (uiModeManager != null && uiModeManager.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION) {
            return true;
        }
        PackageManager pm = ctx.getPackageManager();
        if (pm == null) return false;
        return pm.hasSystemFeature(PackageManager.FEATURE_LEANBACK)
            || !pm.hasSystemFeature(PackageManager.FEATURE_TOUCHSCREEN);
    }

    public boolean handleHardwareRemoteKey(int keyCode) {
        String action = null;
        if (keyCode == KeyEvent.KEYCODE_CHANNEL_UP) {
            action = "channelUp";
        } else if (keyCode == KeyEvent.KEYCODE_CHANNEL_DOWN) {
            action = "channelDown";
        } else if (keyCode == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE && isAnyPlayerActive()) {
            action = "playPause";
        } else if (keyCode == KeyEvent.KEYCODE_MEDIA_PLAY && isAnyPlayerActive()) {
            action = "play";
        } else if (keyCode == KeyEvent.KEYCODE_MEDIA_PAUSE && isAnyPlayerActive()) {
            action = "pause";
        } else if (keyCode == KeyEvent.KEYCODE_MEDIA_STOP && isAnyPlayerActive()) {
            action = "stop";
        } else if (keyCode == KeyEvent.KEYCODE_MEDIA_FAST_FORWARD && isAnyPlayerActive()) {
            action = "fastForward";
        } else if (keyCode == KeyEvent.KEYCODE_MEDIA_REWIND && isAnyPlayerActive()) {
            action = "rewind";
        } else if (keyCode == KeyEvent.KEYCODE_GUIDE) {
            action = "guide";
        } else if (keyCode == KeyEvent.KEYCODE_INFO) {
            action = "info";
        } else if (keyCode == KeyEvent.KEYCODE_MENU && fullscreenActive) {
            action = "menu";
        }

        if (action == null) {
            return false;
        }
        JSObject payload = new JSObject();
        payload.put("action", action);
        notifyListeners("remoteKey", payload);
        return true;
    }

    public boolean handleBackPressWithTvAwareness() {
        if (uiOverlayOpen) {
            JSObject payload = new JSObject();
            payload.put("action", "back");
            notifyListeners("remoteKey", payload);
            return true;
        }
        if (isAnyPlayerActive() && !audioOnlyMode && !isInPipMode) {
            if (isTvDevice()) {
                releaseInternal();
                JSObject payload = new JSObject();
                payload.put("action", "stop");
                notifyListeners("systemAction", payload);
                return true;
            }
            return handleFullscreenBackPress();
        }
        return false;
    }

    public boolean handleFullscreenBackPress() {
        if (isAnyPlayerActive() && !audioOnlyMode && !isInPipMode) {
            audioOnlyMode = true;
            fullscreenActive = false;
            applyCurrentVideoLayout();
            applyWindowModes();
            updateSystemPipParams();
            syncForegroundService();
            JSObject payload = new JSObject();
            payload.put("action", "backToAudio");
            notifyListeners("systemAction", payload);
            return true;
        }
        return false;
    }

    public void handleUserLeaveHint() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            if (shouldAutoEnterPip()) {
                enterPictureInPictureNow();
            }
        }
    }

    private void enterPictureInPictureNow() {
        Activity activity = getActivity();
        if (activity == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        if (!activity.getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)) return;
        if (!isAnyPlayerActive() || audioOnlyMode) return;
        try {
            updateSystemPipParams();
            PictureInPictureParams params = new PictureInPictureParams.Builder()
                .setAspectRatio(computeSafePipAspectRatio())
                .build();
            activity.enterPictureInPictureMode(params);
        } catch (Exception ignored) {
        }
    }

    public void handlePictureInPictureChanged(boolean inPip) {
        mainHandler.post(() -> {
            isInPipMode = inPip;
            WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            View activeView = getActiveVideoView();
            if (inPip) {
                if (webView != null) {
                    webView.setVisibility(View.INVISIBLE);
                }
                if (backdropContainer != null) {
                    backdropContainer.setBackgroundColor(Color.BLACK);
                    backdropContainer.setVisibility(View.VISIBLE);
                }
                if (activeView != null) {
                    FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                    );
                    activeView.setLayoutParams(lp);
                    activeView.setAlpha(1f);
                    activeView.setVisibility(View.VISIBLE);
                }
            } else {
                if (webView != null) {
                    webView.setVisibility(View.VISIBLE);
                }
                applyCurrentVideoLayout();
            }
            applyWindowModes();

            JSObject payload = new JSObject();
            payload.put("inPip", inPip);
            notifyListeners("pipChanged", payload);
        });
    }

    public void reapplyWindowState() {
        mainHandler.post(this::applyWindowModes);
    }

    private void applyWindowModes() {
        Activity activity = getActivity();
        if (activity == null) return;
        Window window = activity.getWindow();
        if (window == null) return;

        boolean hideSystemBars = !isInPipMode;
        boolean isVideoFullscreen = fullscreenActive && !audioOnlyMode && !isInPipMode;
        boolean keepAwake = isAnyPlayerActive()
            && !audioOnlyMode
            && !isInPipMode
            && (isAnyPlayerPlaying()
                || isAnyPlayerBuffering()
                || fullscreenActive);

        if (keepAwake) {
            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        } else {
            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        }
        if (playerView != null) {
            playerView.setKeepScreenOn(keepAwake && !"vlc".equals(currentEngine));
        }
        if (vlcVideoLayout != null) {
            vlcVideoLayout.setKeepScreenOn(keepAwake && "vlc".equals(currentEngine));
        }

        WindowManager.LayoutParams lp = window.getAttributes();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            lp.layoutInDisplayCutoutMode = hideSystemBars
                ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
                : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT;
        }
        lp.screenBrightness = (isVideoFullscreen && desiredBrightness >= 0f)
            ? Math.max(0.05f, Math.min(1.0f, desiredBrightness))
            : WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE;
        window.setAttributes(lp);

        WindowCompat.setDecorFitsSystemWindows(window, !hideSystemBars);
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(
            window,
            window.getDecorView()
        );
        if (controller != null) {
            if (hideSystemBars) {
                controller.setSystemBarsBehavior(
                    WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                );
                controller.hide(WindowInsetsCompat.Type.systemBars());
            } else {
                controller.show(WindowInsetsCompat.Type.systemBars());
            }
        }

        if (isTvDevice()) {
            activity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE);
        } else if (isVideoFullscreen) {
            if ("portrait".equals(requestedOrientation)) {
                activity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT);
            } else if ("unspecified".equals(requestedOrientation)) {
                activity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
            } else {
                activity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
            }
        } else {
            activity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        }
    }

    private void applyCurrentVideoLayout() {
        View activeView = getActiveVideoView();
        if (activeView == null || isInPipMode) return;
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;

        if (audioOnlyMode) {
            if (playerView != null) {
                playerView.setVisibility(View.GONE);
            }
            if (vlcVideoLayout != null) {
                vlcVideoLayout.setVisibility(View.GONE);
            }
            if (backdropContainer != null) {
                backdropContainer.setVisibility(View.GONE);
            }
            syncWebViewBackground(webView, backdropColor);
            activeView.setLayoutParams(new FrameLayout.LayoutParams(1, 1));
            return;
        }

        if (playerView != null) {
            playerView.setVisibility("vlc".equals(currentEngine) ? View.GONE : View.VISIBLE);
        }
        if (vlcVideoLayout != null) {
            vlcVideoLayout.setVisibility("vlc".equals(currentEngine) ? View.VISIBLE : View.GONE);
        }

        if (backdropContainer != null) {
            backdropContainer.setBackgroundColor(Color.BLACK);
            backdropContainer.setVisibility(View.VISIBLE);
        }
        syncWebViewBackground(webView, Color.TRANSPARENT);

        if (fullscreenActive || lastBoundW <= 1 || lastBoundH <= 1 || webView == null) {
            FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            );
            activeView.setLayoutParams(lp);
            activeView.setAlpha(1f);
            activeView.setVisibility(View.VISIBLE);
            return;
        }

        DisplayMetrics dm = getContext().getResources().getDisplayMetrics();
        float density = dm.density;
        int px = webView.getLeft() + (int) Math.round(lastBoundX * density);
        int py = webView.getTop() + (int) Math.round(lastBoundY * density);
        int pw = Math.max(1, (int) Math.round(lastBoundW * density));
        int ph = Math.max(1, (int) Math.round(lastBoundH * density));

        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(pw, ph);
        lp.leftMargin = px;
        lp.topMargin = py;
        activeView.setLayoutParams(lp);
        activeView.setAlpha(1f);
        activeView.setVisibility(lastBoundVisible ? View.VISIBLE : View.GONE);
    }

    private void syncForegroundService() {
        Activity activity = getActivity();
        if (activity == null) return;

        boolean allowBgFromPolicy = "background".equals(currentExitBehavior) || (audioOnlyMode && allowBackgroundAudio);
        boolean shouldRun = isAnyPlayerActive() && allowBgFromPolicy;
        if (shouldRun) {
            Intent intent = new Intent(activity, TeloAudioForegroundService.class);
            intent.setAction(TeloAudioForegroundService.ACTION_START);
            intent.putExtra(TeloAudioForegroundService.EXTRA_TITLE, channelTitle);
            intent.putExtra(TeloAudioForegroundService.EXTRA_SUBTITLE, channelSubtitle);
            intent.putExtra(TeloAudioForegroundService.EXTRA_IS_PLAYING, isAnyPlayerPlaying());
            try {
                ContextCompat.startForegroundService(activity, intent);
                foregroundServiceRunning = true;
            } catch (Exception ignored) {
            }
        } else if (foregroundServiceRunning) {
            foregroundServiceRunning = false;
            try {
                activity.stopService(new Intent(activity, TeloAudioForegroundService.class));
            } catch (Exception ignored) {
            }
        }
    }

    private void handleNotificationAction(String action) {
        mainHandler.post(() -> {
            if ("stop".equals(action)) {
                releaseInternal();
                JSObject payload = new JSObject();
                payload.put("action", "stop");
                notifyListeners("systemAction", payload);
            } else if ("togglePause".equals(action) && isAnyPlayerActive()) {
                boolean nextPlay = !isAnyPlayerPlaying();
                if (exoPlayer != null) {
                    exoPlayer.setPlayWhenReady(nextPlay);
                } else if (vlcPlayer != null) {
                    if (nextPlay) {
                        vlcPaused = false;
                        vlcPlayer.play();
                    } else {
                        vlcPaused = true;
                        vlcPlayer.pause();
                    }
                }
                syncForegroundService();
                JSObject payload = new JSObject();
                payload.put("action", nextPlay ? "play" : "pause");
                notifyListeners("systemAction", payload);
            }
        });
    }

    private void emitState(int state) {
        if (exoPlayer == null) return;
        String stateName = "idle";
        if (state == Player.STATE_BUFFERING) stateName = "buffering";
        else if (state == Player.STATE_READY) stateName = "ready";
        else if (state == Player.STATE_ENDED) stateName = "ended";

        JSObject data = new JSObject();
        data.put("state", stateName);
        data.put("isPlaying", exoPlayer.isPlaying());
        long durationMs = exoPlayer.getDuration();
        data.put("durationSec", durationMs != C.TIME_UNSET && durationMs > 0 ? durationMs / 1000.0 : 0);
        notifyListeners("stateChanged", data);
    }

    private void emitStats() {
        if (vlcPlayer != null) {
            long posMs = vlcPlayer.getTime();
            long durMs = vlcPlayer.getLength();
            int bitrateKbps = 0;
            int lostPictures = 0;
            int w = videoWidth;
            int h = videoHeight;
            String vCodec = "";

            try {
                IMedia.VideoTrack vt = vlcPlayer.getCurrentVideoTrack();
                if (vt != null) {
                    if (vt.width > 0 && vt.height > 0) {
                        w = vt.width;
                        h = vt.height;
                        videoWidth = w;
                        videoHeight = h;
                    }
                    if (vt.codec != null) {
                        vCodec = vt.codec;
                    }
                }
                IMedia activeMedia = vlcPlayer.getMedia();
                if (activeMedia != null) {
                    IMedia.Stats stats = activeMedia.getStats();
                    if (stats != null) {
                        if (stats.demuxBitrate > 0) {
                            bitrateKbps = Math.round(stats.demuxBitrate * 8000f);
                        } else if (stats.inputBitrate > 0) {
                            bitrateKbps = Math.round(stats.inputBitrate * 8000f);
                        }
                        lostPictures = stats.lostPictures;
                    }
                    activeMedia.release();
                }
            } catch (Exception ignored) {
            }

            if (vlcBuffering && !vlcPaused && vlcPlayer.isPlaying()) {
                vlcBuffering = false;
                vlcPlaying = true;
                emitVlcState("ready", true);
                JSObject playEvt = new JSObject();
                playEvt.put("isPlaying", true);
                notifyListeners("playingChanged", playEvt);
            }

            double bufSec = currentBufferMs > 0 ? currentBufferMs / 1000.0 : 1.5;
            JSObject data = new JSObject();
            data.put("currentTimeSec", posMs > 0 ? posMs / 1000.0 : 0);
            data.put("durationSec", durMs > 0 ? durMs / 1000.0 : 0);
            data.put("bufferSeconds", bufSec);
            data.put("bitrateKbps", bitrateKbps);
            data.put("droppedFrames", lostPictures);
            data.put("width", w);
            data.put("height", h);
            if (!vCodec.isEmpty()) {
                data.put("videoCodec", vCodec);
            }
            notifyListeners("stats", data);
            return;
        }

        if (exoPlayer == null) return;
        long posMs = exoPlayer.getCurrentPosition();
        long bufMs = exoPlayer.getBufferedPosition();
        long durMs = exoPlayer.getDuration();
        long bufferSec = Math.max(0, (bufMs - posMs) / 1000L);

        int bitrateKbps = 0;
        Format videoFmt = exoPlayer.getVideoFormat();
        if (videoFmt != null && videoFmt.bitrate != Format.NO_VALUE && videoFmt.bitrate > 0) {
            bitrateKbps = videoFmt.bitrate / 1000;
        } else if (bandwidthMeter != null) {
            long est = bandwidthMeter.getBitrateEstimate();
            if (est > 0) bitrateKbps = (int) (est / 1000L);
        }

        int dropped = 0;
        DecoderCounters counters = exoPlayer.getVideoDecoderCounters();
        if (counters != null) {
            counters.ensureUpdated();
            dropped = counters.droppedBufferCount;
        }

        JSObject data = new JSObject();
        data.put("currentTimeSec", posMs > 0 ? posMs / 1000.0 : 0);
        data.put("durationSec", durMs != C.TIME_UNSET && durMs > 0 ? durMs / 1000.0 : 0);
        data.put("bufferSeconds", bufferSec);
        data.put("bitrateKbps", bitrateKbps);
        data.put("droppedFrames", dropped);
        if (videoFmt != null) {
            data.put("width", videoFmt.width > 0 ? videoFmt.width : 0);
            data.put("height", videoFmt.height > 0 ? videoFmt.height : 0);
            data.put("videoCodec", videoFmt.sampleMimeType != null ? videoFmt.sampleMimeType : "");
        }
        Format audioFmt = exoPlayer.getAudioFormat();
        if (audioFmt != null && audioFmt.sampleMimeType != null) {
            data.put("audioCodec", audioFmt.sampleMimeType);
        }
        notifyListeners("stats", data);
    }

    private String formatTrackLabel(Format fmt, int fallbackIndex, boolean isAudio) {
        StringBuilder sb = new StringBuilder();
        if (fmt.label != null && !fmt.label.trim().isEmpty()) {
            sb.append(fmt.label.trim());
        } else if (fmt.language != null && !fmt.language.trim().isEmpty() && !"und".equalsIgnoreCase(fmt.language)) {
            Locale loc = Locale.forLanguageTag(fmt.language);
            String display = loc.getDisplayLanguage(new Locale("es"));
            sb.append(display != null && !display.isEmpty() ? capitalize(display) : fmt.language.toUpperCase(Locale.ROOT));
        } else {
            sb.append(isAudio ? "Audio " : "Subtítulo ").append(fallbackIndex);
        }

        if (isAudio) {
            String codec = shortCodecName(fmt.sampleMimeType);
            if (!codec.isEmpty()) {
                sb.append(" · ").append(codec);
            }
            if (fmt.channelCount > 0) {
                String chLabel = fmt.channelCount >= 6 ? "5.1" : (fmt.channelCount == 2 ? "Estéreo" : fmt.channelCount + "ch");
                sb.append(" ").append(chLabel);
            }
        }
        return sb.toString();
    }

    private String shortCodecName(String mime) {
        if (mime == null) return "";
        if (MimeTypes.AUDIO_AC3.equals(mime)) return "AC-3";
        if (MimeTypes.AUDIO_E_AC3.equals(mime) || MimeTypes.AUDIO_E_AC3_JOC.equals(mime)) return "E-AC-3";
        if (MimeTypes.AUDIO_MPEG_L2.equals(mime)) return "MP2";
        if (MimeTypes.AUDIO_MPEG.equals(mime)) return "MP3";
        if (MimeTypes.AUDIO_AAC.equals(mime)) return "AAC";
        if (MimeTypes.AUDIO_DTS.equals(mime) || MimeTypes.AUDIO_DTS_HD.equals(mime)) return "DTS";
        return mime.replace("audio/", "").toUpperCase(Locale.ROOT);
    }

    private String capitalize(String s) {
        if (s == null || s.isEmpty()) return s;
        return Character.toUpperCase(s.charAt(0)) + s.substring(1);
    }

    private void emitTracks(Tracks tracks) {
        JSArray audioTracks = new JSArray();
        JSArray subtitleTracks = new JSArray();

        int groupIdx = 0;
        int audioCounter = 1;
        int subCounter = 1;

        for (Tracks.Group group : tracks.getGroups()) {
            int type = group.getType();
            if (type == C.TRACK_TYPE_AUDIO) {
                for (int i = 0; i < group.length; i++) {
                    if (!group.isTrackSupported(i)) continue;
                    Format fmt = group.getTrackFormat(i);
                    JSObject item = new JSObject();
                    item.put("id", groupIdx * 1000 + i);
                    item.put("groupIndex", groupIdx);
                    item.put("trackIndex", i);
                    item.put("label", formatTrackLabel(fmt, audioCounter++, true));
                    item.put("lang", fmt.language != null ? fmt.language : "");
                    item.put("active", group.isTrackSelected(i));
                    audioTracks.put(item);
                }
            } else if (type == C.TRACK_TYPE_TEXT) {
                for (int i = 0; i < group.length; i++) {
                    if (!group.isTrackSupported(i)) continue;
                    Format fmt = group.getTrackFormat(i);
                    JSObject item = new JSObject();
                    item.put("id", groupIdx * 1000 + i);
                    item.put("groupIndex", groupIdx);
                    item.put("trackIndex", i);
                    item.put("label", formatTrackLabel(fmt, subCounter++, false));
                    item.put("lang", fmt.language != null ? fmt.language : "");
                    item.put("active", group.isTrackSelected(i));
                    subtitleTracks.put(item);
                }
            }
            groupIdx++;
        }

        JSObject payload = new JSObject();
        payload.put("audioTracks", audioTracks);
        payload.put("subtitleTracks", subtitleTracks);
        notifyListeners("tracksChanged", payload);
    }

    @PluginMethod
    public void play(PluginCall call) {
        String rawUrl = call.getString("url", "");
        String username = call.getString("username", "");
        String password = call.getString("password", "");
        String mimeHint = call.getString("mimeHint", "mpegts");
        float volume = call.getFloat("volume", 0.9f);
        boolean isMuted = Boolean.TRUE.equals(call.getBoolean("isMuted", false));
        boolean forceCompatible = Boolean.TRUE.equals(call.getBoolean("forceCompatible", false));
        String engine = call.getString("engine", "exoplayer");
        int bufferMs = call.getInt("bufferMs", 0);
        if (bufferMs > 0 && bufferMs < 1500) {
            bufferMs = 1500;
        } else if (bufferMs < 0) {
            bufferMs = 0;
        }
        currentBufferMs = bufferMs;
        String hwAccel = call.getString("hardwareAcceleration", "automatic");
        currentHwAccel = hwAccel != null ? hwAccel : "automatic";
        String exitBehavior = call.getString("exitBehavior", null);
        if ("pip".equals(exitBehavior) || "background".equals(exitBehavior) || "stop".equals(exitBehavior)) {
            currentExitBehavior = exitBehavior;
        }
        currentEngine = "vlc".equalsIgnoreCase(engine) ? "vlc" : "exoplayer";

        if (rawUrl == null || rawUrl.isEmpty()) {
            call.reject("Falta la URL del stream.");
            return;
        }

        final String decodedUrl;
        final String finalUser;
        final String finalPass;
        Uri parsed = Uri.parse(rawUrl);
        String userInfo = parsed.getUserInfo();
        if ((username == null || username.isEmpty()) && userInfo != null && !userInfo.isEmpty()) {
            int colon = userInfo.indexOf(':');
            finalUser = colon >= 0 ? Uri.decode(userInfo.substring(0, colon)) : Uri.decode(userInfo);
            finalPass = colon >= 0 ? Uri.decode(userInfo.substring(colon + 1)) : "";
            String authority = parsed.getHost();
            if (parsed.getPort() > 0) {
                authority += ":" + parsed.getPort();
            }
            decodedUrl = parsed.buildUpon().encodedAuthority(authority).build().toString();
        } else {
            decodedUrl = rawUrl;
            finalUser = username != null ? username : "";
            finalPass = password != null ? password : "";
        }

        final String finalUrl = sanitizeCompatibleDvrUrl(decodedUrl, !finalUser.isEmpty());

        getActivity().runOnUiThread(() -> {
            if (forceCompatible) {
                resetHttpAuthCache();
                preferExtensionSession = true;
            }
            currentStreamUrl = finalUrl;
            currentUsername = finalUser;
            currentPassword = finalPass;
            currentMimeHint = mimeHint != null ? mimeHint : "mpegts";
            currentVolume = volume;
            currentMuted = isMuted;
            retriedSoftwareRenderers = preferExtensionSession;
            retriedHttpCompatible = forceCompatible;

            if ("vlc".equals(currentEngine)) {
                startVlcPlaybackInternal();
            } else {
                startPlaybackInternal(preferExtensionSession || forceCompatible);
            }
            call.resolve();
        });
    }

    private String injectCredentialsForVlc(String url, String username, String password) {
        if (url == null || url.isEmpty() || username == null || username.isEmpty()) {
            return url;
        }
        try {
            Uri uri = Uri.parse(url);
            if (uri.getUserInfo() != null && !uri.getUserInfo().isEmpty()) {
                return url;
            }
            String host = uri.getHost();
            if (host == null || host.isEmpty()) return url;
            String creds = Uri.encode(username) + ":" + Uri.encode(password != null ? password : "");
            StringBuilder authority = new StringBuilder(creds).append("@").append(host);
            if (uri.getPort() > 0) {
                authority.append(":").append(uri.getPort());
            }
            return uri.buildUpon().encodedAuthority(authority.toString()).build().toString();
        } catch (Exception ignored) {
            return url;
        }
    }

    private void emitVlcState(String stateName, boolean isPlaying) {
        JSObject data = new JSObject();
        data.put("state", stateName);
        data.put("isPlaying", isPlaying);
        long durMs = vlcPlayer != null ? vlcPlayer.getLength() : 0;
        data.put("durationSec", durMs > 0 ? durMs / 1000.0 : 0);
        notifyListeners("stateChanged", data);
    }

    private void emitVlcTracks() {
        if (vlcPlayer == null) return;
        JSArray audioTracks = new JSArray();
        JSArray subtitleTracks = new JSArray();
        try {
            int activeAudio = vlcPlayer.getAudioTrack();
            MediaPlayer.TrackDescription[] audios = vlcPlayer.getAudioTracks();
            if (audios != null) {
                for (MediaPlayer.TrackDescription td : audios) {
                    if (td.id < 0) continue;
                    JSObject item = new JSObject();
                    item.put("id", td.id);
                    item.put("groupIndex", 0);
                    item.put("trackIndex", td.id);
                    item.put("label", td.name != null && !td.name.isEmpty() ? td.name : ("Audio " + td.id));
                    item.put("lang", "");
                    item.put("active", td.id == activeAudio);
                    audioTracks.put(item);
                }
            }
            int activeSub = vlcPlayer.getSpuTrack();
            MediaPlayer.TrackDescription[] subs = vlcPlayer.getSpuTracks();
            if (subs != null) {
                for (MediaPlayer.TrackDescription td : subs) {
                    if (td.id < 0) continue;
                    JSObject item = new JSObject();
                    item.put("id", td.id);
                    item.put("groupIndex", 1);
                    item.put("trackIndex", td.id);
                    item.put("label", td.name != null && !td.name.isEmpty() ? td.name : ("Subtítulo " + td.id));
                    item.put("lang", "");
                    item.put("active", td.id == activeSub);
                    subtitleTracks.put(item);
                }
            }
        } catch (Exception ignored) {
        }
        JSObject payload = new JSObject();
        payload.put("audioTracks", audioTracks);
        payload.put("subtitleTracks", subtitleTracks);
        notifyListeners("tracksChanged", payload);
    }

    private void applyVlcAspectMode(String mode) {
        vlcAspectMode = mode != null ? mode : "contain";
        if (vlcPlayer == null) return;
        if ("cover".equals(vlcAspectMode)) {
            vlcPlayer.setVideoScale(MediaPlayer.ScaleType.SURFACE_FIT_SCREEN);
        } else if ("fill".equals(vlcAspectMode)) {
            vlcPlayer.setVideoScale(MediaPlayer.ScaleType.SURFACE_FILL);
        } else {
            vlcPlayer.setVideoScale(MediaPlayer.ScaleType.SURFACE_BEST_FIT);
        }
    }

    private void startVlcPlaybackInternal() {
        ensureBackdropAndPlayerView();
        releaseExoOnly();
        releaseVlcOnly();

        boolean onTv = isTvDevice();
        int cacheMs = currentBufferMs <= 0 ? (onTv ? 1200 : 1500) : currentBufferMs;
        ArrayList<String> options = new ArrayList<>();
        options.add("--network-caching=" + cacheMs);
        options.add("--live-caching=" + cacheMs);
        options.add("--file-caching=" + cacheMs);
        options.add("--audio-time-stretch");
        options.add("--ts-trust-pcr");
        options.add("--drop-late-frames");
        options.add("--skip-frames");
        options.add("--http-reconnect");
        if (onTv) {
            // Avoid CPU-heavy software yadif deinterlacing on Android TV boxes playing 1080i/576i pass streams
            options.add("--deinterlace=0");
            options.add("--avcodec-skiploopfilter=1");
        } else {
            options.add("--deinterlace=-1");
        }
        if ("disabled".equalsIgnoreCase(currentHwAccel)) {
            options.add("--avcodec-hw=none");
        } else {
            options.add("--avcodec-hw=any");
        }

        libVlc = new LibVLC(getContext(), options);
        vlcPlayer = new MediaPlayer(libVlc);
        // Use SurfaceView (useTextureView = false) for direct hardware overlay composition and tight A/V sync
        vlcPlayer.attachViews(vlcVideoLayout, null, true, false);
        applyVlcAspectMode(vlcAspectMode);
        vlcPlayer.setVolume(currentMuted ? 0 : Math.round(Math.max(0f, Math.min(1f, currentVolume)) * 100f));

        vlcBuffering = true;
        vlcPlaying = false;
        vlcPaused = false;
        vlcTracksEmitted = false;
        mainHandler.removeCallbacks(vlcBufferingWatchdog);
        mainHandler.postDelayed(vlcBufferingWatchdog, 600);

        vlcPlayer.setEventListener(event -> {
            final int type = event.type;
            final float bufferingPct = event.getBuffering();
            mainHandler.post(() -> {
                if (vlcPlayer == null) return;
                switch (type) {
                    case MediaPlayer.Event.Opening:
                        vlcBuffering = true;
                        emitVlcState("buffering", false);
                        break;
                    case MediaPlayer.Event.Buffering:
                        if (bufferingPct >= 100f) {
                            vlcBuffering = false;
                            boolean playingNow = vlcPlaying || (!vlcPaused && vlcPlayer.isPlaying());
                            vlcPlaying = playingNow;
                            emitVlcState("ready", playingNow);
                            if (playingNow) {
                                JSObject playEvt = new JSObject();
                                playEvt.put("isPlaying", true);
                                notifyListeners("playingChanged", playEvt);
                            }
                        } else if (!vlcPlaying || bufferingPct < 5f) {
                            vlcBuffering = true;
                            emitVlcState("buffering", vlcPlaying);
                        }
                        break;
                    case MediaPlayer.Event.TimeChanged:
                        if (vlcBuffering && !vlcPaused && vlcPlayer.isPlaying()) {
                            vlcBuffering = false;
                            vlcPlaying = true;
                            emitVlcState("ready", true);
                            JSObject timePlayEvt = new JSObject();
                            timePlayEvt.put("isPlaying", true);
                            notifyListeners("playingChanged", timePlayEvt);
                        }
                        break;
                    case MediaPlayer.Event.Playing:
                        vlcBuffering = false;
                        vlcPlaying = true;
                        vlcPaused = false;
                        if (!vlcTracksEmitted) {
                            vlcTracksEmitted = true;
                            try {
                                vlcPlayer.setSpuTrack(-1);
                            } catch (Exception ignored) {
                            }
                            mainHandler.postDelayed(this::emitVlcTracks, 350);
                        }
                        emitVlcState("ready", true);
                        JSObject playEvt = new JSObject();
                        playEvt.put("isPlaying", true);
                        notifyListeners("playingChanged", playEvt);
                        updateSystemPipParams();
                        syncForegroundService();
                        applyWindowModes();
                        break;
                    case MediaPlayer.Event.Paused:
                        vlcPlaying = false;
                        vlcPaused = true;
                        vlcBuffering = false;
                        emitVlcState("ready", false);
                        JSObject pauseEvt = new JSObject();
                        pauseEvt.put("isPlaying", false);
                        notifyListeners("playingChanged", pauseEvt);
                        updateSystemPipParams();
                        syncForegroundService();
                        applyWindowModes();
                        break;
                    case MediaPlayer.Event.Stopped:
                    case MediaPlayer.Event.EndReached:
                        vlcPlaying = false;
                        vlcBuffering = false;
                        emitVlcState("ended", false);
                        break;
                    case MediaPlayer.Event.Vout:
                        try {
                            IMedia.VideoTrack vt = vlcPlayer.getCurrentVideoTrack();
                            if (vt != null && vt.width > 0 && vt.height > 0) {
                                videoWidth = vt.width;
                                videoHeight = vt.height;
                                updateSystemPipParams();
                                JSObject vs = new JSObject();
                                vs.put("width", vt.width);
                                vs.put("height", vt.height);
                                notifyListeners("videoSize", vs);
                            }
                        } catch (Exception ignored) {
                        }
                        if (vlcBuffering && !vlcPaused && vlcPlayer.isPlaying()) {
                            vlcBuffering = false;
                            vlcPlaying = true;
                            emitVlcState("ready", true);
                        }
                        emitVlcTracks();
                        break;
                    case MediaPlayer.Event.EncounteredError:
                        vlcPlaying = false;
                        vlcBuffering = false;
                        JSObject errEvt = new JSObject();
                        errEvt.put("message", "LibVLC no pudo abrir el stream. Verifica que TVHeadend esté accesible o prueba otro perfil.");
                        errEvt.put("code", -1);
                        notifyListeners("playerError", errEvt);
                        break;
                    default:
                        break;
                }
            });
        });

        String vlcUrl = injectCredentialsForVlc(currentStreamUrl, currentUsername, currentPassword);
        Media media = new Media(libVlc, Uri.parse(vlcUrl));
        if ("disabled".equalsIgnoreCase(currentHwAccel)) {
            media.setHWDecoderEnabled(false, false);
        } else if ("enabled".equalsIgnoreCase(currentHwAccel)) {
            media.setHWDecoderEnabled(true, true);
        } else {
            media.setHWDecoderEnabled(true, false);
        }
        media.addOption(":network-caching=" + cacheMs);
        media.addOption(":live-caching=" + cacheMs);
        media.addOption(":audio-time-stretch");
        media.addOption(":ts-trust-pcr");
        media.addOption(":drop-late-frames");
        media.addOption(":skip-frames");
        media.addOption(":http-user-agent=TeloTV-Android/1.0");
        if (onTv) {
            media.addOption(":deinterlace=0");
        }
        vlcPlayer.setMedia(media);
        media.release();
        vlcPlayer.play();

        applyCurrentVideoLayout();
        applyWindowModes();
        updateSystemPipParams();
        syncForegroundService();

        mainHandler.removeCallbacks(statsRunnable);
        if (statsEnabled) {
            mainHandler.postDelayed(statsRunnable, 1000);
        }
    }

    private void startPlaybackInternal(boolean preferSoftwareVideo) {
        ensureBackdropAndPlayerView();
        ensurePlayerInstance(currentUsername, currentPassword, preferSoftwareVideo);

        MediaItem.Builder itemBuilder = new MediaItem.Builder().setUri(Uri.parse(currentStreamUrl));
        if ("hls".equalsIgnoreCase(currentMimeHint) || currentStreamUrl.toLowerCase(Locale.ROOT).contains(".m3u8")) {
            itemBuilder.setMimeType(MimeTypes.APPLICATION_M3U8);
        }

        exoPlayer.setVolume(currentMuted ? 0f : currentVolume);
        exoPlayer.setMediaItem(itemBuilder.build());
        exoPlayer.prepare();
        exoPlayer.setPlayWhenReady(true);

        applyCurrentVideoLayout();
        applyWindowModes();
        updateSystemPipParams();
        syncForegroundService();

        mainHandler.removeCallbacks(statsRunnable);
        if (statsEnabled) {
            mainHandler.postDelayed(statsRunnable, 1000);
        }
    }

    @PluginMethod
    public void setBounds(PluginCall call) {
        double x = call.getDouble("x", 0.0);
        double y = call.getDouble("y", 0.0);
        double width = call.getDouble("width", 0.0);
        double height = call.getDouble("height", 0.0);
        boolean visible = Boolean.TRUE.equals(call.getBoolean("visible", true));

        getActivity().runOnUiThread(() -> {
            lastBoundX = x;
            lastBoundY = y;
            lastBoundW = width;
            lastBoundH = height;
            lastBoundVisible = visible;
            applyCurrentVideoLayout();
            updateSystemPipParams();
        });
        call.resolve();
    }

    @PluginMethod
    public void setThemeBackdrop(PluginCall call) {
        String hex = call.getString("color", "#0F1115");
        try {
            backdropColor = Color.parseColor(hex);
        } catch (IllegalArgumentException ignored) {
            backdropColor = Color.parseColor("#0F1115");
        }
        getActivity().runOnUiThread(() -> {
            if (backdropContainer != null && audioOnlyMode) {
                backdropContainer.setBackgroundColor(backdropColor);
            }
        });
        call.resolve();
    }

    @PluginMethod
    public void setAudioOnlyMode(PluginCall call) {
        boolean audioOnly = Boolean.TRUE.equals(call.getBoolean("audioOnly", false));
        boolean allowBg = Boolean.TRUE.equals(call.getBoolean("allowBackground", false));

        getActivity().runOnUiThread(() -> {
            audioOnlyMode = audioOnly;
            allowBackgroundAudio = allowBg;
            if (audioOnly) {
                fullscreenActive = false;
            }
            applyCurrentVideoLayout();
            applyWindowModes();
            updateSystemPipParams();
            syncForegroundService();
        });
        call.resolve();
    }

    @PluginMethod
    public void setExitBehavior(PluginCall call) {
        String behavior = call.getString("behavior", "pip");
        getActivity().runOnUiThread(() -> {
            if ("pip".equals(behavior) || "background".equals(behavior) || "stop".equals(behavior)) {
                currentExitBehavior = behavior;
            }
            updateSystemPipParams();
            syncForegroundService();
        });
        call.resolve();
    }

    @PluginMethod
    public void setPipAllowed(PluginCall call) {
        boolean allowed = Boolean.TRUE.equals(call.getBoolean("allowed", true));
        getActivity().runOnUiThread(() -> {
            pipAllowed = allowed;
            updateSystemPipParams();
        });
        call.resolve();
    }

    @PluginMethod
    public void enterPip(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            audioOnlyMode = false;
            pipAllowed = true;
            enterPictureInPictureNow();
        });
        call.resolve();
    }

    @PluginMethod
    public void setChannelMeta(PluginCall call) {
        String title = call.getString("title", "TeloTV");
        String subtitle = call.getString("subtitle", "En directo");
        getActivity().runOnUiThread(() -> {
            channelTitle = title != null && !title.isEmpty() ? title : "TeloTV";
            channelSubtitle = subtitle != null ? subtitle : "En directo";
            if (foregroundServiceRunning) {
                syncForegroundService();
            }
        });
        call.resolve();
    }

    @PluginMethod
    public void fetchImage(PluginCall call) {
        String rawUrl = call.getString("url", "");
        String username = call.getString("username", "");
        String password = call.getString("password", "");
        if (rawUrl == null || rawUrl.isEmpty()) {
            call.reject("Missing image URL");
            return;
        }

        Uri parsed = Uri.parse(rawUrl);
        String userInfo = parsed.getUserInfo();
        final String cleanUrl;
        final String user;
        final String pass;
        if ((username == null || username.isEmpty()) && userInfo != null && !userInfo.isEmpty()) {
            int colon = userInfo.indexOf(':');
            user = colon >= 0 ? Uri.decode(userInfo.substring(0, colon)) : Uri.decode(userInfo);
            pass = colon >= 0 ? Uri.decode(userInfo.substring(colon + 1)) : "";
            String authority = parsed.getHost();
            if (parsed.getPort() > 0) {
                authority += ":" + parsed.getPort();
            }
            cleanUrl = parsed.buildUpon().encodedAuthority(authority).build().toString();
        } else {
            cleanUrl = rawUrl;
            user = username != null ? username : "";
            pass = password != null ? password : "";
        }

        imageExecutor.execute(() -> {
            OkHttpClient client = getHttpClient(user, pass);
            Request req = new Request.Builder()
                .url(cleanUrl)
                .header("User-Agent", "TeloTV-Android/1.0")
                .build();
            try (Response resp = client.newCall(req).execute()) {
                if (!resp.isSuccessful()) {
                    call.reject("HTTP " + resp.code());
                    return;
                }
                ResponseBody body = resp.body();
                if (body == null) {
                    call.reject("Empty image body");
                    return;
                }
                byte[] bytes = body.bytes();
                if (bytes.length == 0 || bytes.length > 2 * 1024 * 1024) {
                    call.reject("Invalid image size");
                    return;
                }
                String contentType = resp.header("Content-Type");
                String mime = inferImageMime(contentType, bytes);
                String b64 = Base64.encodeToString(bytes, Base64.NO_WRAP);
                JSObject res = new JSObject();
                res.put("dataUrl", "data:" + mime + ";base64," + b64);
                call.resolve(res);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Image fetch failed");
            }
        });
    }

    private String inferImageMime(String headerType, byte[] bytes) {
        if (headerType != null) {
            String lower = headerType.toLowerCase(Locale.ROOT);
            if (lower.contains("image/png")) return "image/png";
            if (lower.contains("image/jpeg") || lower.contains("image/jpg")) return "image/jpeg";
            if (lower.contains("image/webp")) return "image/webp";
            if (lower.contains("image/gif")) return "image/gif";
            if (lower.contains("image/svg")) return "image/svg+xml";
        }
        if (bytes.length >= 4 && (bytes[0] & 0xFF) == 0x89 && bytes[1] == 0x50 && bytes[2] == 0x4E && bytes[3] == 0x47) {
            return "image/png";
        }
        if (bytes.length >= 2 && (bytes[0] & 0xFF) == 0xFF && (bytes[1] & 0xFF) == 0xD8) {
            return "image/jpeg";
        }
        return "image/png";
    }

    @PluginMethod
    public void setPaused(PluginCall call) {
        boolean paused = Boolean.TRUE.equals(call.getBoolean("paused", false));
        getActivity().runOnUiThread(() -> {
            if (vlcPlayer != null) {
                if (paused) {
                    vlcPaused = true;
                    vlcPlayer.pause();
                } else {
                    vlcPaused = false;
                    vlcPlayer.play();
                }
                applyWindowModes();
                syncForegroundService();
                return;
            }
            if (exoPlayer != null) {
                exoPlayer.setPlayWhenReady(!paused);
                applyWindowModes();
                syncForegroundService();
            }
        });
        call.resolve();
    }

    @PluginMethod
    public void seekTo(PluginCall call) {
        double seconds = call.getDouble("seconds", 0.0);
        getActivity().runOnUiThread(() -> {
            if (vlcPlayer != null) {
                vlcPlayer.setTime((long) (Math.max(0.0, seconds) * 1000.0));
                return;
            }
            if (exoPlayer != null) {
                exoPlayer.seekTo((long) (Math.max(0.0, seconds) * 1000.0));
            }
        });
        call.resolve();
    }

    @PluginMethod
    public void setVolume(PluginCall call) {
        float volume = call.getFloat("volume", 1.0f);
        boolean muted = Boolean.TRUE.equals(call.getBoolean("muted", false));
        currentVolume = volume;
        currentMuted = muted;
        getActivity().runOnUiThread(() -> {
            if (vlcPlayer != null) {
                vlcPlayer.setVolume(muted ? 0 : Math.round(Math.max(0f, Math.min(1f, volume)) * 100f));
                return;
            }
            if (exoPlayer != null) {
                exoPlayer.setVolume(muted ? 0f : Math.max(0f, Math.min(1f, volume)));
            }
        });
        call.resolve();
    }

    @PluginMethod
    public void setPlaybackRate(PluginCall call) {
        float rate = call.getFloat("rate", 1.0f);
        getActivity().runOnUiThread(() -> {
            float safeRate = Math.max(0.25f, Math.min(2.0f, rate));
            if (vlcPlayer != null) {
                vlcPlayer.setRate(safeRate);
                return;
            }
            if (exoPlayer != null) {
                exoPlayer.setPlaybackParameters(new PlaybackParameters(safeRate));
            }
        });
        call.resolve();
    }

    @PluginMethod
    public void setAspectMode(PluginCall call) {
        String mode = call.getString("mode", "contain");
        getActivity().runOnUiThread(() -> {
            applyVlcAspectMode(mode);
            if (playerView == null) return;
            if ("cover".equals(mode)) {
                playerView.setResizeMode(AspectRatioFrameLayout.RESIZE_MODE_ZOOM);
            } else if ("fill".equals(mode)) {
                playerView.setResizeMode(AspectRatioFrameLayout.RESIZE_MODE_FILL);
            } else {
                playerView.setResizeMode(AspectRatioFrameLayout.RESIZE_MODE_FIT);
            }
        });
        call.resolve();
    }

    @PluginMethod
    public void selectAudioTrack(PluginCall call) {
        int groupIndex = call.getInt("groupIndex", -1);
        int trackIndex = call.getInt("trackIndex", -1);
        getActivity().runOnUiThread(() -> {
            if (vlcPlayer != null) {
                if (trackIndex >= 0) {
                    vlcPlayer.setAudioTrack(trackIndex);
                    emitVlcTracks();
                }
                return;
            }
            if (exoPlayer == null || groupIndex < 0 || trackIndex < 0) return;
            Tracks tracks = exoPlayer.getCurrentTracks();
            if (groupIndex >= tracks.getGroups().size()) return;
            Tracks.Group group = tracks.getGroups().get(groupIndex);
            if (group.getType() != C.TRACK_TYPE_AUDIO) return;

            TrackSelectionOverride override = new TrackSelectionOverride(
                group.getMediaTrackGroup(),
                Collections.singletonList(trackIndex)
            );
            exoPlayer.setTrackSelectionParameters(
                exoPlayer.getTrackSelectionParameters()
                    .buildUpon()
                    .setOverrideForType(override)
                    .build()
            );
        });
        call.resolve();
    }

    @PluginMethod
    public void selectSubtitleTrack(PluginCall call) {
        int groupIndex = call.getInt("groupIndex", -1);
        int trackIndex = call.getInt("trackIndex", -1);
        getActivity().runOnUiThread(() -> {
            if (vlcPlayer != null) {
                vlcPlayer.setSpuTrack(trackIndex < 0 ? -1 : trackIndex);
                emitVlcTracks();
                return;
            }
            if (exoPlayer == null) return;
            TrackSelectionParameters.Builder builder = exoPlayer.getTrackSelectionParameters().buildUpon();
            if (groupIndex < 0 || trackIndex < 0) {
                builder.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true);
                builder.clearOverridesOfType(C.TRACK_TYPE_TEXT);
                exoPlayer.setTrackSelectionParameters(builder.build());
                return;
            }
            Tracks tracks = exoPlayer.getCurrentTracks();
            if (groupIndex >= tracks.getGroups().size()) return;
            Tracks.Group group = tracks.getGroups().get(groupIndex);
            if (group.getType() != C.TRACK_TYPE_TEXT) return;

            builder.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false);
            builder.setOverrideForType(new TrackSelectionOverride(
                group.getMediaTrackGroup(),
                Collections.singletonList(trackIndex)
            ));
            exoPlayer.setTrackSelectionParameters(builder.build());
        });
        call.resolve();
    }

    @PluginMethod
    public void setFullscreen(PluginCall call) {
        boolean fullscreen = Boolean.TRUE.equals(call.getBoolean("fullscreen", false));
        String orientation = call.getString("orientation", null);
        getActivity().runOnUiThread(() -> {
            fullscreenActive = fullscreen;
            if (orientation != null && !orientation.isEmpty()) {
                requestedOrientation = orientation;
            }
            applyCurrentVideoLayout();
            applyWindowModes();
        });
        call.resolve();
    }

    @PluginMethod
    public void setOrientation(PluginCall call) {
        String mode = call.getString("mode", "landscape");
        getActivity().runOnUiThread(() -> {
            requestedOrientation = mode != null && !mode.isEmpty() ? mode : "landscape";
            applyWindowModes();
        });
        call.resolve();
    }

    @PluginMethod
    public void setScreenBrightness(PluginCall call) {
        Float value = call.getFloat("brightness", -1f);
        getActivity().runOnUiThread(() -> {
            desiredBrightness = value != null ? value : -1f;
            applyWindowModes();
        });
        call.resolve();
    }

    @PluginMethod
    public void openExternalVideo(PluginCall call) {
        String url = call.getString("url", "");
        String title = call.getString("title", "Reproducir con");
        if (url == null || url.isEmpty()) {
            call.reject("Falta la URL del vídeo.");
            return;
        }
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("No hay actividad disponible.");
            return;
        }
        try {
            Intent viewIntent = new Intent(Intent.ACTION_VIEW);
            viewIntent.setDataAndType(Uri.parse(url), "video/*");
            viewIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            Intent chooser = Intent.createChooser(
                viewIntent,
                title != null && !title.isEmpty() ? title : "Reproducir con"
            );
            activity.startActivity(chooser);
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage() != null ? e.getMessage() : "No hay reproductor externo disponible.");
        }
    }

    @PluginMethod
    public void getDeviceCapabilities(PluginCall call) {
        Activity activity = getActivity();
        Context ctx = activity != null ? activity : getContext();
        PackageManager pm = ctx != null ? ctx.getPackageManager() : null;
        boolean hasTouch = pm == null || pm.hasSystemFeature(PackageManager.FEATURE_TOUCHSCREEN);
        boolean hasLeanback = pm != null && pm.hasSystemFeature(PackageManager.FEATURE_LEANBACK);
        JSObject res = new JSObject();
        res.put("isTv", isTvDevice());
        res.put("hasTouchscreen", hasTouch);
        res.put("isLeanback", hasLeanback);
        call.resolve(res);
    }

    @PluginMethod
    public void setUiOverlayOpen(PluginCall call) {
        boolean open = Boolean.TRUE.equals(call.getBoolean("open", false));
        getActivity().runOnUiThread(() -> uiOverlayOpen = open);
        call.resolve();
    }

    @PluginMethod
    public void setStatsEnabled(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(() -> {
                statsEnabled = enabled;
                mainHandler.removeCallbacks(statsRunnable);
                if (enabled && isAnyPlayerActive()) {
                    emitStats();
                    mainHandler.postDelayed(statsRunnable, 1000);
                }
            });
        }
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getActivity().runOnUiThread(this::releaseInternal);
        call.resolve();
    }

    private void releaseInternal() {
        mainHandler.removeCallbacks(statsRunnable);
        mainHandler.removeCallbacks(vlcBufferingWatchdog);
        audioOnlyMode = false;
        isInPipMode = false;
        foregroundServiceRunning = false;
        fullscreenActive = false;
        requestedOrientation = "landscape";
        desiredBrightness = -1f;

        Activity activity = getActivity();
        if (activity != null) {
            try {
                activity.stopService(new Intent(activity, TeloAudioForegroundService.class));
            } catch (Exception ignored) {
            }
        }

        releaseExoOnly();
        releaseVlcOnly();

        if (playerView != null) {
            playerView.setVisibility(View.GONE);
        }
        if (vlcVideoLayout != null) {
            vlcVideoLayout.setVisibility(View.GONE);
        }
        if (backdropContainer != null) {
            backdropContainer.setVisibility(View.GONE);
        }
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            webView.setVisibility(View.VISIBLE);
            syncWebViewBackground(webView, backdropColor);
        }
        applyWindowModes();
        updateSystemPipParams();
    }

    @Override
    protected void handleOnPause() {
        Activity activity = getActivity();
        boolean inSystemPip = isInPipMode || (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && activity != null && activity.isInPictureInPictureMode());
        if (inSystemPip) {
            return;
        }
        if ("background".equals(currentExitBehavior) || (audioOnlyMode && allowBackgroundAudio)) {
            syncForegroundService();
        }
    }

    @Override
    protected void handleOnStop() {
        Activity activity = getActivity();
        boolean inSystemPip = isInPipMode || (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && activity != null && activity.isInPictureInPictureMode());
        if (inSystemPip) {
            return;
        }
        if ("stop".equals(currentExitBehavior)) {
            if (isAnyPlayerActive()) {
                releaseInternal();
                JSObject payload = new JSObject();
                payload.put("action", "stop");
                notifyListeners("systemAction", payload);
            }
            return;
        }
        if ("background".equals(currentExitBehavior) || (audioOnlyMode && allowBackgroundAudio)) {
            syncForegroundService();
            return;
        }
        if (exoPlayer != null && exoPlayer.getPlayWhenReady()) {
            exoPlayer.setPlayWhenReady(false);
        }
        if (vlcPlayer != null && vlcPlaying) {
            vlcPaused = true;
            vlcPlayer.pause();
        }
    }

    @Override
    protected void handleOnDestroy() {
        releaseInternal();
        imageExecutor.shutdownNow();
    }
}
