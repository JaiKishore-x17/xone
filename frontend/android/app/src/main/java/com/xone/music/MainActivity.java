package com.xone.music;

import android.Manifest;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebView;
import androidx.annotation.NonNull;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.util.ArrayList;
import java.util.List;

public class MainActivity extends BridgeActivity {

    public interface BlePermissionCallback {
        void onResult(boolean granted);
    }

    public interface AudioPermissionCallback {
        void onResult(boolean granted);
    }

    private static final int REQUEST_CODE_BLE_PERMISSIONS = 4109;
    private static final int REQUEST_CODE_AUDIO_PERMISSIONS = 4110;
    private static final int REQUEST_CODE_POST_NOTIFICATIONS = 4111;
    private static final String UPDATE_PREFS_NAME = "xone_update_prefs";
    private static final String KEY_ASKED_POST_NOTIFICATIONS = "asked_post_notifications";
    private BlePermissionCallback pendingBlePermissionCallback;
    private AudioPermissionCallback pendingAudioPermissionCallback;
    private boolean lastImeVisible = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(XoneAudioPlugin.class);
        registerPlugin(XoneJamPlugin.class);
        registerPlugin(AppUpdaterPlugin.class);
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        if (window != null) {
            window.setStatusBarColor(Color.BLACK);
            window.setNavigationBarColor(Color.BLACK);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                WindowManager.LayoutParams lp = window.getAttributes();
                lp.layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
                window.setAttributes(lp);
            }
            WindowInsetsControllerCompat insetsController =
                WindowCompat.getInsetsController(window, window.getDecorView());
            if (insetsController != null) {
                insetsController.setAppearanceLightStatusBars(false);
                insetsController.setAppearanceLightNavigationBars(false);
            }

            ViewCompat.setOnApplyWindowInsetsListener(window.getDecorView(), (view, insets) -> {
                boolean imeVisible = insets.isVisible(WindowInsetsCompat.Type.ime());
                if (imeVisible != lastImeVisible) {
                    lastImeVisible = imeVisible;
                    WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                    if (webView != null) {
                        final String js = imeVisible
                            ? "window.dispatchEvent(new Event('keyboardWillShow'));"
                            : "window.dispatchEvent(new Event('keyboardDidHide'));"
                              + "if(document.activeElement&&document.activeElement.id==='xone-search-input'){document.activeElement.blur();}";
                        webView.post(() -> webView.evaluateJavascript(js, null));
                    }
                }
                return ViewCompat.onApplyWindowInsets(view, insets);
            });
        }

        UpdateCheckWorker.schedule(getApplicationContext());
        requestNotificationPermissionIfNeeded();
    }

    private void requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            return;
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
            == PackageManager.PERMISSION_GRANTED
        ) {
            return;
        }
        SharedPreferences prefs = getSharedPreferences(UPDATE_PREFS_NAME, MODE_PRIVATE);
        if (prefs.getBoolean(KEY_ASKED_POST_NOTIFICATIONS, false)) {
            return;
        }
        prefs.edit().putBoolean(KEY_ASKED_POST_NOTIFICATIONS, true).apply();
        ActivityCompat.requestPermissions(
            this,
            new String[] { Manifest.permission.POST_NOTIFICATIONS },
            REQUEST_CODE_POST_NOTIFICATIONS
        );
    }

    public String[] getRequiredBlePermissions() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return new String[] {
                Manifest.permission.BLUETOOTH_SCAN,
                Manifest.permission.BLUETOOTH_ADVERTISE,
                Manifest.permission.BLUETOOTH_CONNECT
            };
        }
        return new String[] {
            Manifest.permission.ACCESS_FINE_LOCATION
        };
    }

    public boolean hasBlePermissions() {
        for (String perm : getRequiredBlePermissions()) {
            if (ContextCompat.checkSelfPermission(this, perm) != PackageManager.PERMISSION_GRANTED) {
                return false;
            }
        }
        return true;
    }

    public void ensureBlePermissions(@NonNull BlePermissionCallback callback) {
        if (hasBlePermissions()) {
            callback.onResult(true);
            return;
        }

        List<String> missing = new ArrayList<>();
        for (String perm : getRequiredBlePermissions()) {
            if (ContextCompat.checkSelfPermission(this, perm) != PackageManager.PERMISSION_GRANTED) {
                missing.add(perm);
            }
        }

        if (missing.isEmpty()) {
            callback.onResult(true);
            return;
        }

        if (pendingBlePermissionCallback != null) {
            pendingBlePermissionCallback.onResult(false);
        }
        pendingBlePermissionCallback = callback;
        ActivityCompat.requestPermissions(
            this,
            missing.toArray(new String[0]),
            REQUEST_CODE_BLE_PERMISSIONS
        );
    }

    public String getRequiredAudioPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return Manifest.permission.READ_MEDIA_AUDIO;
        }
        return Manifest.permission.READ_EXTERNAL_STORAGE;
    }

    public boolean hasAudioStoragePermission() {
        return ContextCompat.checkSelfPermission(this, getRequiredAudioPermission())
            == PackageManager.PERMISSION_GRANTED;
    }

    public void ensureAudioStoragePermission(@NonNull AudioPermissionCallback callback) {
        if (hasAudioStoragePermission()) {
            callback.onResult(true);
            return;
        }
        if (pendingAudioPermissionCallback != null) {
            pendingAudioPermissionCallback.onResult(false);
        }
        pendingAudioPermissionCallback = callback;
        ActivityCompat.requestPermissions(
            this,
            new String[] { getRequiredAudioPermission() },
            REQUEST_CODE_AUDIO_PERMISSIONS
        );
    }

    @Override
    public void onRequestPermissionsResult(
        int requestCode,
        @NonNull String[] permissions,
        @NonNull int[] grantResults
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQUEST_CODE_BLE_PERMISSIONS && pendingBlePermissionCallback != null) {
            BlePermissionCallback callback = pendingBlePermissionCallback;
            pendingBlePermissionCallback = null;
            boolean granted = grantResults.length > 0 && hasBlePermissions();
            callback.onResult(granted);
        } else if (requestCode == REQUEST_CODE_AUDIO_PERMISSIONS && pendingAudioPermissionCallback != null) {
            AudioPermissionCallback callback = pendingAudioPermissionCallback;
            pendingAudioPermissionCallback = null;
            boolean granted = grantResults.length > 0 && hasAudioStoragePermission();
            callback.onResult(granted);
        }
    }
}
