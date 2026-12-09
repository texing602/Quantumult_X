// 联通余量第二个号（a 账号位）Quantumult X 版 v2，未实测
// v2：拉取作者脚本失败自动重试 3 次；拉取成功后缓存脚本，
// 之后拉取失败时用缓存执行，避免 GitHub 偶尔连不上就整次不查。
var __filename = '/Scripts/_a_10010.js';
var url = 'https://github.com/ChinaTelecomOperators/ChinaUnicom/releases/download/Prerelease-Alpha/_a_10010.js';
var CACHE_KEY = 'chinaunicom_a_script_cache';

function run(body) {
  eval(body);
}

function tryFetch(attempt) {
  $task.fetch({ url: url }).then(function (response) {
    if (response && response.body && response.body.length > 10000) {
      try { $prefs.setValueForKey(response.body, CACHE_KEY); } catch (e) {}
      run(response.body);
    } else if (attempt < 3) {
      tryFetch(attempt + 1);
    } else {
      fallback('响应为空');
    }
  }, function (reason) {
    if (attempt < 3) {
      tryFetch(attempt + 1);
    } else {
      fallback(String(reason && reason.error ? reason.error : reason));
    }
  });
}

function fallback(err) {
  var cached = null;
  try { cached = $prefs.valueForKey(CACHE_KEY); } catch (e) {}
  if (cached && cached.length > 10000) {
    console.log('拉取脚本失败，使用缓存执行: ' + err);
    run(cached);
  } else {
    $notify('联通余量(a)', '拉取脚本失败', err);
    $done();
  }
}

tryFetch(1);
