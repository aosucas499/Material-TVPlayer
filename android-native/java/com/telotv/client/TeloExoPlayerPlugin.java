package com.telotv.client;

import android.app.Activity;
import android.graphics.Color;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.DisplayMetrics;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.webkit.WebView;
import android.widget.FrameLayout;

import androidx.annotation.NonNull;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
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

import java.util.Collections;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;

import okhttp3.OkHttpClient;

@UnstableApi
@CapacitorPlugin(name = "TeloExoPlayer")
public class TeloExoPlayerPlugin extends Plugin {

    private ExoPlayer exoPlayer;
    private PlayerView playerView;
    private FrameLayout backdropContainer;
    private DefaultBandwidthMeter bandwidthMeter;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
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
    private boolean preferExtensionSession = false;

    private final Runnable statsRunnable = new Runnable() {
        @Override
        public void run() {
            if (exoPlayer != null) {
                emitStats();
                mainHandler.postDelayed(this, 1000);
            }
        }
    };

    private OkHttpClient getHttpClient(String username, String password) {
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

    private void ensureBackdropAndPlayerView() {
        WebView webView = getBridge().getWebView();
        if (webView == null) return;
        ViewParent parent = webView.getParent();
        if (!(parent instanceof ViewGroup)) return;
        ViewGroup root = (ViewGroup) parent;

        if (backdropContainer == null) {
            backdropContainer = new FrameLayout(getContext());
            backdropContainer.setBackgroundColor(backdropColor);
            backdropContainer.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            ));
            root.addView(backdropContainer, 0);
        }

        if (playerView == null) {
            LayoutInflater inflater = LayoutInflater.from(getContext());
            playerView = (PlayerView) inflater.inflate(R.layout.layout_exo_player, backdropContainer, false);
            backdropContainer.addView(playerView, new FrameLayout.LayoutParams(1, 1));
        }

        backdropContainer.setVisibility(View.VISIBLE);
        webView.setBackgroundColor(Color.TRANSPARENT);
    }

    private DefaultRenderersFactory buildRenderersFactory(boolean preferExtension) {
        return new NextRenderersFactory(getContext())
            .setExtensionRendererMode(
                preferExtension
                    ? DefaultRenderersFactory.EXTENSION_RENDERER_MODE_PREFER
                    : DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON
            )
            .setEnableDecoderFallback(true);
    }

    private void ensurePlayerInstance(String username, String password, boolean preferExtension) {
        if (exoPlayer != null) {
            exoPlayer.release();
            exoPlayer = null;
        }

        bandwidthMeter = new DefaultBandwidthMeter.Builder(getContext()).build();

        DefaultRenderersFactory renderersFactory = buildRenderersFactory(preferExtension);

        DefaultLoadControl loadControl = new DefaultLoadControl.Builder()
            .setBufferDurationsMs(3000, 20000, 1000, 2000)
            .build();

        OkHttpClient client = getHttpClient(username, password);
        OkHttpDataSource.Factory httpFactory = new OkHttpDataSource.Factory(client)
            .setUserAgent("TeloTV-Android/1.0");

        DefaultExtractorsFactory extractorsFactory = new DefaultExtractorsFactory()
            .setTsExtractorFlags(
                DefaultTsPayloadReaderFactory.FLAG_DETECT_ACCESS_UNITS
                    | DefaultTsPayloadReaderFactory.FLAG_ALLOW_NON_IDR_KEYFRAMES
            )
            .setTsExtractorTimestampSearchBytes(112800 * 3);

        DefaultMediaSourceFactory mediaSourceFactory = new DefaultMediaSourceFactory(getContext(), extractorsFactory)
            .setDataSourceFactory(httpFactory);

        exoPlayer = new ExoPlayer.Builder(getContext(), renderersFactory)
            .setLoadControl(loadControl)
            .setMediaSourceFactory(mediaSourceFactory)
            .setBandwidthMeter(bandwidthMeter)
            .build();

        if (playerView != null) {
            playerView.setPlayer(exoPlayer);
        }

        exoPlayer.addListener(new Player.Listener() {
            @Override
            public void onPlaybackStateChanged(int playbackState) {
                emitState(playbackState);
            }

            @Override
            public void onIsPlayingChanged(boolean isPlaying) {
                JSObject data = new JSObject();
                data.put("isPlaying", isPlaying);
                notifyListeners("playingChanged", data);
            }

            @Override
            public void onVideoSizeChanged(@NonNull VideoSize videoSize) {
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
                if (!retriedSoftwareRenderers && isDecoderError(error) && !currentStreamUrl.isEmpty()) {
                    retriedSoftwareRenderers = true;
                    preferExtensionSession = true;
                    mainHandler.post(() -> startPlaybackInternal(true));
                    return;
                }
                JSObject data = new JSObject();
                data.put("message", mapExoError(error));
                data.put("code", error.errorCode);
                notifyListeners("playerError", data);
            }
        });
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

    private String mapExoError(PlaybackException error) {
        Throwable cause = error.getCause();
        String detail = cause != null && cause.getMessage() != null ? cause.getMessage() : error.getMessage();
        int code = error.errorCode;
        if (code == PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS && detail != null && detail.contains("401")) {
            return "TVHeadend rechazó el acceso (401). Verifica usuario y contraseña.";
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

        if (rawUrl == null || rawUrl.isEmpty()) {
            call.reject("Falta la URL del stream.");
            return;
        }

        final String finalUrl;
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
            finalUrl = parsed.buildUpon().encodedAuthority(authority).build().toString();
        } else {
            finalUrl = rawUrl;
            finalUser = username != null ? username : "";
            finalPass = password != null ? password : "";
        }

        getActivity().runOnUiThread(() -> {
            currentStreamUrl = finalUrl;
            currentUsername = finalUser;
            currentPassword = finalPass;
            currentMimeHint = mimeHint != null ? mimeHint : "mpegts";
            currentVolume = volume;
            currentMuted = isMuted;
            retriedSoftwareRenderers = preferExtensionSession;

            startPlaybackInternal(preferExtensionSession);
            call.resolve();
        });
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

        mainHandler.removeCallbacks(statsRunnable);
        mainHandler.postDelayed(statsRunnable, 1000);
    }

    @PluginMethod
    public void setBounds(PluginCall call) {
        double x = call.getDouble("x", 0.0);
        double y = call.getDouble("y", 0.0);
        double width = call.getDouble("width", 0.0);
        double height = call.getDouble("height", 0.0);
        boolean visible = Boolean.TRUE.equals(call.getBoolean("visible", true));

        getActivity().runOnUiThread(() -> {
            if (playerView == null) return;
            WebView webView = getBridge().getWebView();
            if (webView == null) return;

            DisplayMetrics dm = getContext().getResources().getDisplayMetrics();
            float density = dm.density;

            int px = webView.getLeft() + (int) Math.round(x * density);
            int py = webView.getTop() + (int) Math.round(y * density);
            int pw = Math.max(1, (int) Math.round(width * density));
            int ph = Math.max(1, (int) Math.round(height * density));

            FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(pw, ph);
            lp.leftMargin = px;
            lp.topMargin = py;
            playerView.setLayoutParams(lp);
            playerView.setAlpha(visible && width > 1 && height > 1 ? 1f : 0f);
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
            if (backdropContainer != null) {
                backdropContainer.setBackgroundColor(backdropColor);
            }
        });
        call.resolve();
    }

    @PluginMethod
    public void setPaused(PluginCall call) {
        boolean paused = Boolean.TRUE.equals(call.getBoolean("paused", false));
        getActivity().runOnUiThread(() -> {
            if (exoPlayer != null) {
                exoPlayer.setPlayWhenReady(!paused);
            }
        });
        call.resolve();
    }

    @PluginMethod
    public void seekTo(PluginCall call) {
        double seconds = call.getDouble("seconds", 0.0);
        getActivity().runOnUiThread(() -> {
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
        getActivity().runOnUiThread(() -> {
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
            if (exoPlayer != null) {
                exoPlayer.setPlaybackParameters(new PlaybackParameters(Math.max(0.25f, Math.min(2.0f, rate))));
            }
        });
        call.resolve();
    }

    @PluginMethod
    public void setAspectMode(PluginCall call) {
        String mode = call.getString("mode", "contain");
        getActivity().runOnUiThread(() -> {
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
        getActivity().runOnUiThread(() -> {
            Activity activity = getActivity();
            if (activity == null) return;
            WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(
                activity.getWindow(),
                activity.getWindow().getDecorView()
            );
            if (fullscreen) {
                controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                controller.hide(WindowInsetsCompat.Type.systemBars());
            } else {
                controller.show(WindowInsetsCompat.Type.systemBars());
            }
        });
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getActivity().runOnUiThread(this::releaseInternal);
        call.resolve();
    }

    private void releaseInternal() {
        mainHandler.removeCallbacks(statsRunnable);
        if (playerView != null) {
            playerView.setPlayer(null);
        }
        if (exoPlayer != null) {
            exoPlayer.release();
            exoPlayer = null;
        }
        if (backdropContainer != null) {
            backdropContainer.setVisibility(View.GONE);
        }
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            webView.setBackgroundColor(backdropColor);
        }
    }

    @Override
    protected void handleOnPause() {
        if (exoPlayer != null) {
            exoPlayer.setPlayWhenReady(false);
        }
    }

    @Override
    protected void handleOnDestroy() {
        releaseInternal();
    }
}
