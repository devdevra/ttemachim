package app.ttemachim.android;

import android.app.Activity;
import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.kakao.sdk.common.KakaoSdk;
import com.kakao.sdk.common.model.ClientError;
import com.kakao.sdk.common.model.ClientErrorCause;
import com.kakao.sdk.user.UserApiClient;
import kotlin.Unit;

/**
 * 카카오톡으로 로그인(카카오 SDK). 기기에 깔린 카카오톡이 이미 로그인돼 있으면 비밀번호 없이 동의만 하고 돌아와요.
 * 화면(public/app-login.js)은 액세스 토큰을 서버 POST /api/app/kakao 로 보내고, 서버가 카카오에 확인한 뒤 앱 열쇠를 줍니다.
 * 카카오톡이 없거나 실패하면 화면이 예전 방식(브라우저 카카오 로그인)으로 이어 갑니다.
 * 참고: developers.kakao.com/docs/latest/ko/kakaologin/android (isKakaoTalkLoginAvailable, loginWithKakaoTalk, 취소는 ClientErrorCause.Cancelled)
 */
@CapacitorPlugin(name = "KakaoLogin")
public class KakaoLoginPlugin extends Plugin {

    private String appKey;

    @Override
    public void load() {
        appKey = readKey(getContext());
        if (appKey != null) KakaoSdk.init(getContext().getApplicationContext(), appKey);
    }

    private static String readKey(Context ctx) {
        try {
            ApplicationInfo ai = ctx.getPackageManager().getApplicationInfo(ctx.getPackageName(), PackageManager.GET_META_DATA);
            String v = ai.metaData == null ? null : ai.metaData.getString("app.ttemachim.KAKAO_NATIVE_APP_KEY");
            if (v == null || !v.startsWith("k:")) return null;
            v = v.substring(2).trim();
            return v.isEmpty() ? null : v;
        } catch (Exception e) {
            return null;
        }
    }

    /** { configured: 앱 키가 들어간 빌드인지, talk: 카카오톡으로 로그인할 수 있는지 } */
    @PluginMethod
    public void available(PluginCall call) {
        JSObject r = new JSObject();
        boolean on = appKey != null;
        r.put("configured", on);
        r.put("talk", on && UserApiClient.Companion.getInstance().isKakaoTalkLoginAvailable(getContext()));
        call.resolve(r);
    }

    /** 카카오톡으로 로그인 → { accessToken }. 취소는 code CANCELLED, 그 밖의 실패는 FAILED(화면이 브라우저 로그인으로 이어 감). */
    @PluginMethod
    public void login(PluginCall call) {
        Activity act = getActivity();
        if (appKey == null || act == null) { call.reject("카카오 앱 키가 없는 빌드예요.", "UNAVAILABLE"); return; }
        UserApiClient api = UserApiClient.Companion.getInstance();
        if (!api.isKakaoTalkLoginAvailable(act)) { call.reject("카카오톡이 없어요.", "UNAVAILABLE"); return; }
        api.loginWithKakaoTalk(act, (token, error) -> {
            if (error != null) {
                boolean cancelled = error instanceof ClientError && ((ClientError) error).getReason() == ClientErrorCause.Cancelled;
                if (cancelled) call.reject("로그인을 취소했어요.", "CANCELLED");
                else call.reject(error.getMessage() != null ? error.getMessage() : "카카오톡 로그인에 실패했어요.", "FAILED");
            } else if (token == null) {
                call.reject("카카오톡 로그인에 실패했어요.", "FAILED");
            } else {
                JSObject r = new JSObject();
                r.put("accessToken", token.getAccessToken());
                call.resolve(r);
            }
            return Unit.INSTANCE;
        });
    }
}
