// Quantumult X 定时脚本: App Store / GitHub 更新监测, 用 Bark 推送
// 配置在 BoxJS 的「更新监测」里填写:
// @updateWatch.barkKey / @updateWatch.appStoreApps / @updateWatch.githubRepos
// App Store 每行: AppID|国家代码|名称, 也可直接粘贴 App Store 链接
// GitHub 每行: owner/repo|tag前缀|名称, tag前缀和名称可留空, 也可直接粘贴仓库链接
// task_local: 7 9 * * * update-watch-bark-v14.js, tag=更新监测Bark, enabled=true

var DEFAULT_APPSTORE_TEXT = "1443988620|us|Quantumult X";
var DEFAULT_GITHUB_TEXT = "imxieyi/Kernarium|andarium-|Kernarium / Andarium";

var APPSTORE_APPS = [];
var GITHUB_REPOS = [];
var INCLUDE_PRERELEASES = false;

var STATE_KEY = "@updateWatch.state";
var LEGACY_STATE_KEY = "UPDATE_WATCH_STATE_V1";
var state = {};
var bark = getBarkConfig();
var jobs = [];
var jobIndex = 0;
var firstRunMessages = [];
var updateMessages = [];
var errors = [];

function trimText(value) {
  return String(value || "").replace(/^\s+|\s+$/g, "");
}

function parseJson(text) {
  try { return JSON.parse(text); } catch (e) { return null; }
}

function getBoxValue(key) {
  var match = String(key || "").match(/^@([^.]+)\.(.+)$/);
  var root, parts, i, value;
  if (!match) return $prefs.valueForKey(key);
  root = parseJson($prefs.valueForKey(match[1]) || "");
  if (root && typeof root === "object") {
    parts = match[2].split(".");
    value = root;
    for (i = 0; i < parts.length; i++) {
      if (!value || typeof value !== "object") { value = undefined; break; }
      value = value[parts[i]];
    }
    if (value !== undefined) return value;
  }
  return $prefs.valueForKey(key);
}

function setBoxValue(value, key) {
  var match = String(key || "").match(/^@([^.]+)\.(.+)$/);
  var root, parts, i, target;
  if (!match) {
    $prefs.setValueForKey(value, key);
    return;
  }
  root = parseJson($prefs.valueForKey(match[1]) || "");
  if (!root || typeof root !== "object") root = {};
  parts = match[2].split(".");
  target = root;
  for (i = 0; i < parts.length - 1; i++) {
    if (!target[parts[i]] || typeof target[parts[i]] !== "object") target[parts[i]] = {};
    target = target[parts[i]];
  }
  target[parts[parts.length - 1]] = value;
  $prefs.setValueForKey(JSON.stringify(root), match[1]);
}

function getPref(keys) {
  var i, value;
  for (i = 0; i < keys.length; i++) {
    value = getBoxValue(keys[i]);
    if (value !== null && value !== undefined && trimText(value) !== "") return trimText(value);
  }
  return "";
}

function parseBarkUrl(value) {
  var match = trimText(value).match(/^(https?:\/\/[^\/]+)\/([^\/\?\s]+)(?:\/|$)/i);
  if (!match) return null;
  if (match[2].indexOf("[") !== -1) return null;
  return { server: match[1], key: match[2] };
}

function getBarkConfig() {
  var key = getPref(["@updateWatch.barkKey", "BARK_KEY", "UPDATE_WATCH_BARK_KEY"]);
  var server = getPref(["@updateWatch.barkServer", "BARK_SERVER", "UPDATE_WATCH_BARK_SERVER"]);
  var parsed;

  if (!key) {
    parsed = parseBarkUrl(getPref(["@a.10010v4.bark", "@ChinaUnicom.10010v4.bark"]));
    if (parsed) {
      key = parsed.key;
      if (!server) server = parsed.server;
    }
  }

  if (!server) server = "https://api.day.app";
  server = server.replace(/\/+$/, "");
  return { key: key, server: server, icon: getPref(["@updateWatch.iconUrl"]), showIcon: getBoxValue("@updateWatch.showIcon") !== false && getBoxValue("@updateWatch.showIcon") !== "false" };
}

function splitConfigLines(text) {
  var raw = String(text || "").split(/\r?\n|;/);
  var lines = [];
  var i, line;
  for (i = 0; i < raw.length; i++) {
    line = trimText(raw[i]);
    if (line && line.charAt(0) !== "#") lines.push(line);
  }
  return lines;
}

function parseAppStoreConfig(text) {
  var lines = splitConfigLines(text);
  var apps = [];
  var i, line, parts, match, id, country, name;

  for (i = 0; i < lines.length; i++) {
    line = lines[i];
    id = "";
    country = "us";
    name = "";

    match = line.match(/apps\.apple\.com\/(?:([a-z]{2})\/)?app\/(?:[^\/]+\/)?id([0-9]+)/i);
    if (match) {
      if (match[1]) country = match[1].toLowerCase();
      id = match[2];
      parts = line.split("|");
      if (parts.length > 1) name = trimText(parts[1]);
    } else {
      parts = line.split("|");
      id = trimText(parts[0]).replace(/^id/i, "");
      if (parts.length > 1 && trimText(parts[1])) country = trimText(parts[1]).toLowerCase();
      if (parts.length > 2) name = trimText(parts[2]);
    }

    if (!/^[0-9]+$/.test(id)) {
      errors.push("App Store 配置无效: " + line);
      continue;
    }
    apps.push({ name: name || ("App Store " + id), id: id, country: country });
  }
  return apps;
}

function parseGitHubConfig(text) {
  var lines = splitConfigLines(text);
  var repos = [];
  var i, line, parts, match, repo, tagPrefix, name;

  for (i = 0; i < lines.length; i++) {
    line = lines[i];
    parts = line.split("|");
    repo = trimText(parts[0]);
    tagPrefix = parts.length > 1 ? trimText(parts[1]) : "";
    name = parts.length > 2 ? trimText(parts[2]) : "";

    match = repo.match(/github\.com\/([^\/\s]+)\/([^\/\s#?]+)/i);
    if (match) repo = match[1] + "/" + match[2].replace(/\.git$/i, "");
    repo = repo.replace(/^\/+|\/+$/g, "");

    if (!/^[^\/\s]+\/[^\/\s]+$/.test(repo)) {
      errors.push("GitHub 配置无效: " + line);
      continue;
    }
    repos.push({ name: name || repo, repo: repo, tagPrefix: tagPrefix });
  }
  return repos;
}

function prefBool(key) {
  var value = getBoxValue(key);
  if (value === true) return true;
  return /^(true|1|yes|on)$/i.test(trimText(value));
}

function loadConfig() {
  var appStoreRaw = getBoxValue("@updateWatch.appStoreApps");
  var githubRaw = getBoxValue("@updateWatch.githubRepos");
  var appStoreText = appStoreRaw === null || appStoreRaw === undefined ? DEFAULT_APPSTORE_TEXT : String(appStoreRaw);
  var githubText = githubRaw === null || githubRaw === undefined ? DEFAULT_GITHUB_TEXT : String(githubRaw);

  APPSTORE_APPS = parseAppStoreConfig(appStoreText);
  GITHUB_REPOS = parseGitHubConfig(githubText);
  INCLUDE_PRERELEASES = prefBool("@updateWatch.includePrereleases");
}

function versionParts(value) {
  var match = String(value || "").match(/[0-9]+(?:\.[0-9]+)*/);
  var parts, i;
  if (!match) return [];
  parts = match[0].split(".");
  for (i = 0; i < parts.length; i++) parts[i] = parseInt(parts[i], 10) || 0;
  return parts;
}

function compareVersion(a, b) {
  var pa = versionParts(a);
  var pb = versionParts(b);
  var len = Math.max(pa.length, pb.length);
  var i, va, vb;
  for (i = 0; i < len; i++) {
    va = pa[i] || 0;
    vb = pb[i] || 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

function cleanNotes(text, limit) {
  var value = trimText(text).replace(/\r/g, "");
  if (value.length > limit) value = value.slice(0, limit) + "…";
  return value;
}

function fetchJson(url, headers, callback) {
  $task.fetch({ url: url, method: "GET", headers: headers || {} }).then(function (response) {
    var data;
    if (!response || response.statusCode < 200 || response.statusCode >= 300) {
      callback("HTTP " + (response ? response.statusCode : "?"), null);
      return;
    }
    data = parseJson(response.body || "");
    if (!data) {
      callback("返回内容不是 JSON", null);
      return;
    }
    callback(null, data);
  }, function (reason) {
    callback(reason && reason.error ? reason.error : "请求失败", null);
  });
}

function recordResult(id, name, version, dateText, notes, url, icon) {
  var old = state[id];
  name = trimText(name).replace(/\s+App$/i, "");
  var message;

  if (!old || !old.version) {
    state[id] = { version: version, date: dateText || "", url: url || "" };
    firstRunMessages.push(name + " " + version);
    console.log("[更新监测] 首次记录 " + name + " " + version);
    return;
  }

  if (compareVersion(version, old.version) > 0) {
    message = {
      title: name,
      subtitle: "新版" + version + (dateText ? " " + dateText : "") +
        "・旧版" + old.version + (old.date ? " " + old.date : ""),
      body: cleanNotes(notes, 900) || "点开查看更新说明。",
      url: url || "",
      icon: icon || ""
    };
    updateMessages.push(message);
    state[id] = { version: version, date: dateText || "", url: url || "" };
    console.log("[更新监测] 发现新版 " + name + " " + old.version + " -> " + version);
    return;
  }

  console.log("[更新监测] 无新版 " + name + " 当前 " + version + " 已记录 " + old.version);
}

function checkAppStore(app, done) {
  var url = "https://itunes.apple.com/lookup?id=" + encodeURIComponent(app.id) +
    "&country=" + encodeURIComponent(app.country || "us");

  function record(item, notes) {
    recordResult(
      "appstore:" + app.id + ":" + (app.country || "us"),
      app.name.indexOf("App Store ") === 0 && item.trackName ? item.trackName : app.name,
      item.version,
      item.currentVersionReleaseDate ? String(item.currentVersionReleaseDate).slice(0, 10) : "",
      notes || "",
      item.trackViewUrl || "",
      item.artworkUrl512 || item.artworkUrl100 || item.artworkUrl60 || ""
    );
    done();
  }

  fetchJson(url, { "User-Agent": "Quantumult X Update Watch" }, function (error, data) {
    var item, notes, chinese;
    if (error) {
      errors.push(app.name + ": " + error);
      done();
      return;
    }
    item = data.results && data.results[0];
    if (!item || !item.version) {
      errors.push(app.name + ": App Store 未返回版本");
      done();
      return;
    }
    notes = item.releaseNotes || "";
    chinese = (notes.match(/[\u4e00-\u9fff]/g) || []).length;
    if (chinese > 3 || (app.country || "us") === "cn") {
      record(item, notes);
      return;
    }
    fetchJson("https://itunes.apple.com/lookup?id=" + encodeURIComponent(app.id) + "&country=cn",
      { "User-Agent": "Quantumult X Update Watch" }, function (cnError, cnData) {
        var cnItem = !cnError && cnData && cnData.results ? cnData.results[0] : null;
        var cnNotes = cnItem && cnItem.version === item.version ? (cnItem.releaseNotes || "") : "";
        if ((cnNotes.match(/[\u4e00-\u9fff]/g) || []).length > 3) {
          console.log("[更新监测] " + app.name + " 已使用中国区中文更新说明");
          record(item, cnNotes);
          return;
        }
        record(item, notes);
      });
  });
}

function decodeXml(text) {
  return String(text || "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function checkGitHubAtom(item, apiError, done) {
  var url = "https://github.com/" + item.repo + "/releases.atom";
  $task.fetch({
    url: url,
    method: "GET",
    headers: { "User-Agent": "Quantumult X Update Watch" }
  }).then(function (response) {
    var body, entries, i, entry, linkMatch, titleMatch, updatedMatch, contentMatch;
    var tag, version, title, notes;
    if (!response || response.statusCode < 200 || response.statusCode >= 300) {
      errors.push(item.name + ": " + apiError + "; Atom HTTP " + (response ? response.statusCode : "?"));
      done();
      return;
    }
    body = String(response.body || "");
    entries = body.split("<entry>").slice(1);
    for (i = 0; i < entries.length; i++) {
      entry = entries[i];
      linkMatch = entry.match(/<link[^>]+href="([^"]+\/releases\/tag\/([^"]+))"/);
      if (!linkMatch) continue;
      try { tag = decodeURIComponent(linkMatch[2]); } catch (e) { tag = linkMatch[2]; }
      if (item.tagPrefix && tag.indexOf(item.tagPrefix) !== 0) continue;
      titleMatch = entry.match(/<title>([\s\S]*?)<\/title>/);
      title = titleMatch ? decodeXml(titleMatch[1].replace(/<[^>]+>/g, "")).trim() : tag;
      if (!INCLUDE_PRERELEASES && /(alpha|beta|preview|prerelease|pre-release|rc[0-9]*|dev)/i.test(tag + " " + title)) continue;
      version = item.tagPrefix ? tag.slice(item.tagPrefix.length) : tag;
      updatedMatch = entry.match(/<updated>([^<]+)<\/updated>/);
      contentMatch = entry.match(/<content[^>]*>([\s\S]*?)<\/content>/);
      notes = contentMatch ? decodeXml(contentMatch[1]).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() : title;
      console.log("[更新监测] " + item.name + " GitHub API " + apiError + ", 已改用 Atom");
      recordResult(
        "github:" + item.repo + ":" + (item.tagPrefix || ""),
        item.name,
        version,
        updatedMatch ? updatedMatch[1].slice(0, 10) : "",
        notes || title,
        decodeXml(linkMatch[1]),
        "https://github.com/" + item.repo.split("/")[0] + ".png"
      );
      done();
      return;
    }
    errors.push(item.name + ": " + apiError + "; Atom 没找到符合条件的 Release");
    done();
  }, function (reason) {
    errors.push(item.name + ": " + apiError + "; Atom " + (reason && reason.error ? reason.error : "请求失败"));
    done();
  });
}

function checkGitHub(item, done) {
  var url = "https://api.github.com/repos/" + item.repo + "/releases?per_page=20";
  var headers = {
    "Accept": "application/vnd.github+json",
    "User-Agent": "Quantumult X Update Watch"
  };

  fetchJson(url, headers, function (error, data) {
    var i, release, tag, version;
    if (error) {
      checkGitHubAtom(item, error, done);
      return;
    }
    if (!data || typeof data.length !== "number") {
      checkGitHubAtom(item, "GitHub 未返回 Releases", done);
      return;
    }

    for (i = 0; i < data.length; i++) {
      release = data[i];
      if (!release || release.draft || (release.prerelease && !INCLUDE_PRERELEASES)) continue;
      tag = release.tag_name || "";
      if (item.tagPrefix && tag.indexOf(item.tagPrefix) !== 0) continue;
      version = item.tagPrefix ? tag.slice(item.tagPrefix.length) : tag;
      recordResult(
        "github:" + item.repo + ":" + (item.tagPrefix || ""),
        item.name,
        version,
        release.published_at ? String(release.published_at).slice(0, 10) : "",
        release.body || release.name || "",
        release.html_url || "",
        (release.author && release.author.avatar_url) || ("https://github.com/" + item.repo.split("/")[0] + ".png")
      );
      done();
      return;
    }

    errors.push(item.name + ": 没找到符合条件的正式 Release");
    done();
  });
}

function sendBark(title, subtitle, body, url, done, icon) {
  var payload;

  if (!bark.key) {
    $notify(title, subtitle, body, url ? { "open-url": url } : {});
    console.log("[更新监测] 未找到 Bark Key, 已改用 Quantumult X 本地通知");
    done();
    return;
  }

  payload = {
    device_key: bark.key,
    title: title,
    subtitle: subtitle,
    body: body,
    group: "更新监测",
    isArchive: "1"
  };
  if (!subtitle) delete payload.subtitle;
  if (url) payload.url = url;
  if (bark.showIcon && /^https?:\/\//i.test(icon || bark.icon || "")) payload.icon = icon || bark.icon;

  $task.fetch({
    url: bark.server + "/push",
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify(payload)
  }).then(function (response) {
    var data = parseJson(response && response.body ? response.body : "");
    if (!response || response.statusCode < 200 || response.statusCode >= 300 || (data && data.code !== 200)) {
      console.log("[更新监测] Bark 推送失败 HTTP " + (response ? response.statusCode : "?"));
      $notify(title, subtitle, body, url ? { "open-url": url } : {});
    } else {
      console.log("[更新监测] Bark 推送成功: " + title);
    }
    done();
  }, function (reason) {
    console.log("[更新监测] Bark 推送失败: " + (reason && reason.error ? reason.error : "请求失败"));
    $notify(title, subtitle, body, url ? { "open-url": url } : {});
    done();
  });
}

function translateLibre(text, done) {
  var instances = [
    "https://translate.argosopentech.com/translate",
    "https://libretranslate.com/translate",
    "https://translate.fedilab.app/translate",
    "https://translate.terraprint.co/translate"
  ];
  function next(index) {
    if (index >= instances.length) {
      done(null);
      return;
    }
    $task.fetch({
      url: instances[index],
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": "Mozilla/5.0" },
      body: JSON.stringify({ q: text, source: "auto", target: "zh", format: "text" })
    }).then(function (response) {
      var data = parseJson(response && response.body ? response.body : "");
      var translated = data ? data.translatedText : "";
      if (!response || response.statusCode < 200 || response.statusCode >= 300 || !trimText(translated)) {
        console.log("[更新监测] LibreTranslate 翻译失败 HTTP " + (response ? response.statusCode : "?"));
        next(index + 1);
        return;
      }
      done(trimText(translated));
    }, function (reason) {
      console.log("[更新监测] LibreTranslate 翻译失败 " + (reason && reason.error ? reason.error : "请求失败"));
      next(index + 1);
    });
  }
  next(0);
}

function translateYoudao(text, done) {
  var url = "https://fanyi.youdao.com/translate?&doctype=json&type=AUTO&i=" + encodeURIComponent(text);
  $task.fetch({ url: url, method: "GET", headers: { "User-Agent": "Mozilla/5.0" } }).then(function (response) {
    var data = parseJson(response && response.body ? response.body : "");
    var translated = "";
    var i, j;
    if (data && data.translateResult) {
      for (i = 0; i < data.translateResult.length; i++) {
        for (j = 0; j < data.translateResult[i].length; j++) {
          if (data.translateResult[i][j] && data.translateResult[i][j].tgt) {
            translated += data.translateResult[i][j].tgt;
          }
        }
      }
    }
    if (!response || response.statusCode < 200 || response.statusCode >= 300 || !trimText(translated)) {
      console.log("[更新监测] 有道翻译失败 HTTP " + (response ? response.statusCode : "?"));
      done(null);
      return;
    }
    done(trimText(translated));
  }, function (reason) {
    console.log("[更新监测] 有道翻译失败 " + (reason && reason.error ? reason.error : "请求失败"));
    done(null);
  });
}

function translateMicrosoft(text, done) {
  $task.fetch({
    url: "https://edge.microsoft.com/translate/auth",
    method: "GET",
    headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36 Edg/122.0.0.0" }
  }).then(function (authResponse) {
    var token = trimText(authResponse && authResponse.body ? authResponse.body : "");
    if (!authResponse || authResponse.statusCode < 200 || authResponse.statusCode >= 300 || !token) {
      console.log("[更新监测] Microsoft 翻译鉴权失败 HTTP " + (authResponse ? authResponse.statusCode : "?"));
      done(null);
      return;
    }
    $task.fetch({
      url: "https://api-edge.cognitive.microsofttranslator.com/translate?api-version=3.0&to=zh-Hans",
      method: "POST",
      headers: {
        "Authorization": "Bearer " + token,
        "Content-Type": "application/json; charset=utf-8",
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36 Edg/122.0.0.0"
      },
      body: JSON.stringify([{ Text: text }])
    }).then(function (response) {
      var data = parseJson(response && response.body ? response.body : "");
      var translated = data && data[0] && data[0].translations && data[0].translations[0] ?
        data[0].translations[0].text : "";
      if (!response || response.statusCode < 200 || response.statusCode >= 300 || !trimText(translated)) {
        console.log("[更新监测] Microsoft 翻译失败 HTTP " + (response ? response.statusCode : "?"));
        done(null);
        return;
      }
      done(trimText(translated));
    }, function (reason) {
      console.log("[更新监测] Microsoft 翻译失败 " + (reason && reason.error ? reason.error : "请求失败"));
      done(null);
    });
  }, function (reason) {
    console.log("[更新监测] Microsoft 翻译鉴权失败 " + (reason && reason.error ? reason.error : "请求失败"));
    done(null);
  });
}

function translateGoogle(text, done) {
  var url = "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=zh-CN&dt=t&q=" +
    encodeURIComponent(text);
  $task.fetch({ url: url, method: "GET", headers: { "User-Agent": "Mozilla/5.0" } }).then(function (response) {
    var data = parseJson(response && response.body ? response.body : "");
    var translated = "";
    var i;
    if (response && response.statusCode >= 200 && response.statusCode < 300 &&
        data && data[0] && typeof data[0].length === "number") {
      for (i = 0; i < data[0].length; i++) {
        if (data[0][i] && data[0][i][0]) translated += data[0][i][0];
      }
    }
    if (!trimText(translated) || trimText(translated) === text) {
      console.log("[更新监测] Google 翻译失败 HTTP " + (response ? response.statusCode : "?"));
      done(null);
      return;
    }
    done(trimText(translated));
  }, function (reason) {
    console.log("[更新监测] Google 翻译失败 " + (reason && reason.error ? reason.error : "请求失败"));
    done(null);
  });
}

function translateMyMemory(text, done) {
  var source = /[\u3040-\u30ff]/.test(text) ? "ja" : (/[\uac00-\ud7af]/.test(text) ? "ko" : "en");
  var chunks = [];
  var rest = text;
  var cut;
  while (rest.length > 400) {
    cut = rest.lastIndexOf("\n", 400);
    if (cut < 100) cut = rest.lastIndexOf(". ", 400);
    if (cut < 100) cut = 400;
    chunks.push(rest.slice(0, cut + 1));
    rest = rest.slice(cut + 1);
  }
  if (rest) chunks.push(rest);

  function next(index, output) {
    var url;
    if (index >= chunks.length) {
      done(trimText(output) || null);
      return;
    }
    url = "https://api.mymemory.translated.net/get?q=" + encodeURIComponent(chunks[index]) +
      "&langpair=" + encodeURIComponent(source + "|zh-CN");
    $task.fetch({ url: url, method: "GET", headers: { "User-Agent": "Mozilla/5.0" } }).then(function (response) {
      var data = parseJson(response && response.body ? response.body : "");
      var translated = data && data.responseData ? data.responseData.translatedText : "";
      if (!response || response.statusCode < 200 || response.statusCode >= 300 || !translated ||
          /QUERY LENGTH LIMIT|INVALID|NO QUERY SPECIFIED/i.test(translated)) {
        console.log("[更新监测] MyMemory 翻译失败 HTTP " + (response ? response.statusCode : "?"));
        done(null);
        return;
      }
      next(index + 1, output + translated);
    }, function (reason) {
      console.log("[更新监测] MyMemory 翻译失败 " + (reason && reason.error ? reason.error : "请求失败"));
      done(null);
    });
  }
  next(0, "");
}

function translateBody(text, done) {
  var value = String(text || "");
  var chinese = (value.match(/[\u4e00-\u9fff]/g) || []).length;
  var letters = (value.match(/[A-Za-z]/g) || []).length;
  if (!value || letters < 3 || (chinese > 20 && chinese * 2 > letters)) {
    done(value);
    return;
  }
  translateLibre(value, function (libreTranslated) {
    if (libreTranslated) { done(libreTranslated); return; }
    translateYoudao(value, function (youdaoTranslated) {
      if (youdaoTranslated) { done(youdaoTranslated); return; }
      translateMicrosoft(value, function (translated) {
        if (translated) { done(translated); return; }
        translateGoogle(value, function (googleTranslated) {
          if (googleTranslated) { done(googleTranslated); return; }
          translateMyMemory(value, function (myMemoryTranslated) {
            done(myMemoryTranslated || value);
          });
        });
      });
    });
  });
}

function sendMessages(messages, index, done) {
  var message;
  if (index >= messages.length) {
    done();
    return;
  }
  message = messages[index];
  translateBody(message.body, function (body) {
    sendBark(message.title, message.subtitle, body, message.url, function () {
      sendMessages(messages, index + 1, done);
    }, message.icon);
  });
}

function finish() {
  setBoxValue(JSON.stringify(state), STATE_KEY);

  if (errors.length) console.log("[更新监测] 错误: " + errors.join("; "));

  if (updateMessages.length) {
    sendMessages(updateMessages, 0, function () { $done(); });
    return;
  }

  if (firstRunMessages.length) {
    sendBark(
      "更新监测已开始",
      "共 " + firstRunMessages.length + " 项",
      "当前版本:\n" + firstRunMessages.join("\n") + "\n以后发现更高版本才推送。",
      "",
      function () { $done(); }
    );
    return;
  }

  if (errors.length && !APPSTORE_APPS.length && !GITHUB_REPOS.length) {
    $notify("更新监测失败", "", errors.join("\n"));
  }
  $done();
}

function runNextJob() {
  var job;
  if (jobIndex >= jobs.length) {
    finish();
    return;
  }
  job = jobs[jobIndex++];
  job(runNextJob);
}

(function main() {
  var saved = parseJson(getBoxValue(STATE_KEY) || "");
  var i;

  if (saved && typeof saved === "object") state = saved;
  loadConfig();

  for (i = 0; i < APPSTORE_APPS.length; i++) {
    (function (app) {
      jobs.push(function (done) { checkAppStore(app, done); });
    })(APPSTORE_APPS[i]);
  }
  for (i = 0; i < GITHUB_REPOS.length; i++) {
    (function (repo) {
      jobs.push(function (done) { checkGitHub(repo, done); });
    })(GITHUB_REPOS[i]);
  }

  runNextJob();
})();
