package com.fuzen.kagen

import android.content.res.Configuration
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

class MainActivity : TauriActivity() {
  private var currentIsDark: Boolean? = null

  private fun isSystemDark(config: Configuration = resources.configuration): Boolean {
    return (config.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
  }

  private fun applyLandscapeSystemBars(config: Configuration = resources.configuration) {
    val isLandscape = config.orientation == Configuration.ORIENTATION_LANDSCAPE
    val controller = WindowCompat.getInsetsController(window, window.decorView)
    controller.systemBarsBehavior =
      WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
    if (isLandscape) {
      controller.hide(WindowInsetsCompat.Type.navigationBars())
    } else {
      controller.show(WindowInsetsCompat.Type.navigationBars())
    }
  }

  private fun applySystemBars(isDark: Boolean) {
    val barColor = Color.parseColor(if (isDark) "#171717" else "#FFFFFF")
    val pageColor = Color.parseColor(if (isDark) "#111111" else "#F3F3F3")

    enableEdgeToEdge(
      statusBarStyle = if (isDark) {
        SystemBarStyle.dark(Color.TRANSPARENT)
      } else {
        SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT)
      },
      navigationBarStyle = if (isDark) {
        SystemBarStyle.dark(barColor)
      } else {
        SystemBarStyle.light(barColor, barColor)
      }
    )

    window.decorView.setBackgroundColor(pageColor)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      window.isNavigationBarContrastEnforced = false
    }

    val controller = WindowCompat.getInsetsController(window, window.decorView)
    controller.isAppearanceLightStatusBars = !isDark
    controller.isAppearanceLightNavigationBars = !isDark
  }

  inner class AndroidThemeBridge {
    @JavascriptInterface
    fun setSystemBarsTheme(isDark: Boolean) {
      runOnUiThread {
        currentIsDark = isDark
        applySystemBars(isDark)
        applyLandscapeSystemBars()
      }
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    applySystemBars(currentIsDark ?: isSystemDark())
    super.onCreate(savedInstanceState)
    applyLandscapeSystemBars()
  }

  override fun onResume() {
    super.onResume()
    applySystemBars(currentIsDark ?: isSystemDark())
    applyLandscapeSystemBars()
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (hasFocus) {
      applyLandscapeSystemBars()
    }
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    applySystemBars(currentIsDark ?: isSystemDark(newConfig))
    applyLandscapeSystemBars(newConfig)
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    webView.addJavascriptInterface(AndroidThemeBridge(), "KagenAndroidBridge")
  }
}
