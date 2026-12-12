package app.ttemachim.android;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // 시스템 스플래시(styles.xml AppTheme.NoActionBarLaunch). 안드로이드 8~11에서도 12+와 같은 모양으로 보입니다.
        SplashScreen.installSplashScreen(this);
        // 앱 안에 직접 만든 플러그인(npm 패키지가 아닌 것)은 super.onCreate 전에 등록합니다.
        registerPlugin(KakaoLoginPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
