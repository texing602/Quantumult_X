// 联通余量第二个号（a 账号位）验证码登录 Quantumult X 版，未实测
// 强制 namespace=a 后拉取作者脚本执行，配置走 @a.10010v4.*
var __filename = '/Scripts/_a_10010_sms_sign.js';
var url = 'https://github.com/ChinaTelecomOperators/ChinaUnicom/releases/download/Prerelease-Alpha/_a_10010_sms_sign.js';
$task.fetch({ url: url }).then(function (response) {
  if (response && response.body && response.body.length > 1000) {
    eval(response.body);
  } else {
    $notify('联通余量(a)', '拉取脚本失败', '响应为空');
    $done();
  }
}, function (reason) {
  $notify('联通余量(a)', '拉取脚本失败', String(reason && reason.error ? reason.error : reason));
  $done();
});
