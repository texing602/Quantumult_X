// Quantumult X 定时脚本: App Store / GitHub 更新监测, 用 Bark 推送
// 配置在 BoxJS 的「更新监测」里填写:
// @updateWatch.barkKey / @updateWatch.appStoreApps / @updateWatch.githubRepos
// App Store 每行: AppID|国家代码|名称, 也可直接粘贴 App Store 链接
// GitHub 每行: owner/repo|tag前缀|名称, tag前缀和名称可留空, 也可直接粘贴仓库链接
// task_local: 7 9 * * * update-watch-bark-v27.js, tag=更新监测Bark, enabled=true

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
var duplicateNotices = [];
var boxRootCache = {};

function trimText(value) {
  return String(value || "").replace(/^\s+|\s+$/g, "");
}

function parseJson(text) {
  try { return JSON.parse(text); } catch (e) { return null; }
}

function getBoxValue(key) {
  if (!boxRootCache) boxRootCache = {};
  var match = String(key || "").match(/^@([^.]+)\.(.+)$/);
  var root, parts, i, value;
  if (!match) return $prefs.valueForKey(key);
  root = boxRootCache[match[1]] || parseJson($prefs.valueForKey(match[1]) || "");
  if (root && typeof root === "object") {
    boxRootCache[match[1]] = root;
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
  if (!boxRootCache) boxRootCache = {};
  var match = String(key || "").match(/^@([^.]+)\.(.+)$/);
  var root, parts, i, target;
  if (!match) {
    $prefs.setValueForKey(value, key);
    return;
  }
  root = boxRootCache[match[1]] || parseJson($prefs.valueForKey(match[1]) || "");
  if (!root || typeof root !== "object") root = {};
  boxRootCache[match[1]] = root;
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
  var normalized = String(text || "")
    .replace(/\s+(?=https?:\/\/)/g, "\n")
    .replace(/\s+(?=[0-9]{6,}\|)/g, "\n")
    .replace(/\s+(?=[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\|)/g, "\n");
  var raw = normalized.split(/\r?\n|;/);
  var lines = [];
  var i, line;
  for (i = 0; i < raw.length; i++) {
    line = trimText(raw[i]);
    if (line && line.charAt(0) !== "#") lines.push(line);
  }
  return lines;
}

function parseAppStoreConfig(text, meta) {
  var lines = splitConfigLines(text);
  var apps = [];
  var seen = {};
  var i, line, parts, match, id, country, name;
  if (meta) { meta.keptLines = []; meta.duplicates = []; }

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
      if (meta) meta.keptLines.push(line);
      continue;
    }
    if (seen[id]) {
      if (meta) meta.duplicates.push((name || seen[id].name) + " (App Store)");
      console.log("[更新监测] 重复添加已去除 " + (name || seen[id].name) + " (App Store)");
      continue;
    }
    seen[id] = { name: name || ("App Store " + id) };
    if (meta) meta.keptLines.push(line);
    apps.push({ name: name || ("App Store " + id), id: id, country: country, hasName: !!name, rawLine: line });
  }
  return apps;
}

function parseGitHubConfig(text, meta) {
  var lines = splitConfigLines(text);
  var repos = [];
  var seen = {};
  var i, line, parts, match, repo, tagPrefix, name, dedupeKey;
  if (meta) { meta.keptLines = []; meta.duplicates = []; }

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
      if (meta) meta.keptLines.push(line);
      continue;
    }
    dedupeKey = repo.toLowerCase() + "|" + tagPrefix.toLowerCase();
    if (seen[dedupeKey]) {
      if (meta) meta.duplicates.push((name || repo) + " (GitHub)");
      console.log("[更新监测] 重复添加已去除 " + (name || repo) + " (GitHub)");
      continue;
    }
    seen[dedupeKey] = true;
    if (meta) meta.keptLines.push(line);
    repos.push({ name: name || repo, repo: repo, tagPrefix: tagPrefix, hasName: !!name, rawLine: line });
  }
  return repos;
}

function prefBool(key) {
  var value = getBoxValue(key);
  if (value === true) return true;
  return /^(true|1|yes|on)$/i.test(trimText(value));
}

function replaceConfigLine(key, matcher, replacement) {
  var raw = getBoxValue(key);
  var lines, i, changed = false;
  if (raw === null || raw === undefined) return;
  lines = splitConfigLines(raw);
  for (i = 0; i < lines.length; i++) {
    if (matcher(lines[i])) {
      lines[i] = replacement;
      changed = true;
    }
  }
  if (changed) setBoxValue(lines.join("\n"), key);
}

function addAppStoreName(app, name) {
  var cleanName = trimText(app.hasName ? app.name : name).replace(/\s+App$/i, "").replace(/\|/g, " ");
  if (!cleanName) return;
  replaceConfigLine("@updateWatch.appStoreApps", function (line) {
    var text = trimText(line);
    return text.indexOf("id" + app.id) !== -1 ||
      trimText(text.split("|")[0]).replace(/^id/i, "") === app.id;
  }, app.id + "|" + (app.country || "us") + "|" + cleanName);
  console.log("[更新监测] 已自动添加名称 " + cleanName);
}

function addGitHubNames() {
  var i, repo;
  for (i = 0; i < GITHUB_REPOS.length; i++) {
    repo = GITHUB_REPOS[i];
    (function (item) {
      replaceConfigLine("@updateWatch.githubRepos", function (line) {
        var parts = trimText(line).split("|");
        var repoPart = trimText(parts[0]);
        var prefix = repoPart.indexOf("github.com/") !== -1 ? "" : trimText(parts[1] || "");
        return repoPart.toLowerCase().indexOf(item.repo.toLowerCase()) !== -1 &&
          prefix.toLowerCase() === (item.tagPrefix || "").toLowerCase();
      }, item.repo + "|" + (item.tagPrefix || "") + "|" + item.name);
    })(repo);
  }
}

function loadConfig() {
  var appStoreRaw = getBoxValue("@updateWatch.appStoreApps");
  var githubRaw = getBoxValue("@updateWatch.githubRepos");
  var appStoreText = appStoreRaw === null || appStoreRaw === undefined ? DEFAULT_APPSTORE_TEXT : String(appStoreRaw);
  var githubText = githubRaw === null || githubRaw === undefined ? DEFAULT_GITHUB_TEXT : String(githubRaw);

  var appMeta = {};
  var githubMeta = {};
  APPSTORE_APPS = parseAppStoreConfig(appStoreText, appMeta);
  GITHUB_REPOS = parseGitHubConfig(githubText, githubMeta);
  duplicateNotices = appMeta.duplicates.concat(githubMeta.duplicates);
  if (appMeta.duplicates.length && appStoreRaw !== null && appStoreRaw !== undefined) {
    setBoxValue(appMeta.keptLines.join("\n"), "@updateWatch.appStoreApps");
  }
  if (githubMeta.duplicates.length && githubRaw !== null && githubRaw !== undefined) {
    setBoxValue(githubMeta.keptLines.join("\n"), "@updateWatch.githubRepos");
  }
  INCLUDE_PRERELEASES = prefBool("@updateWatch.includePrereleases");
  addGitHubNames();
  console.log("[更新监测] 配置 App Store " + APPSTORE_APPS.length + " 个, GitHub " + GITHUB_REPOS.length + " 个");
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
  var value = String(text || "").replace(/\r/g, "");
  value = value.replace(/!\[[^\]]*\]\([^)]*\)/g, "");
  value = value.replace(/<img[^>]*>/gi, "");
  value = value.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  value = value.replace(/<[^>]+>/g, "");
  value = value.replace(/https?:\/\/\S+/g, "");
  value = value.replace(/^#{1,6}\s*/gm, "");
  value = value.replace(/[*_`>]/g, "");
  value = value.replace(/[ \t]+/g, " ");
  value = value.replace(/\n{3,}/g, "\n\n");
  value = trimText(value);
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

function fetchText(url, headers, callback) {
  $task.fetch({ url: url, method: "GET", headers: headers || {} }).then(function (response) {
    if (!response || response.statusCode < 200 || response.statusCode >= 300) {
      callback("HTTP " + (response ? response.statusCode : "?"), "");
      return;
    }
    callback(null, response.body || "");
  }, function (reason) {
    callback(reason && reason.error ? reason.error : "请求失败", "");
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
      subtitle: "新版:" + version + (dateText ? " " + dateText : ""),
      body: "旧版:" + old.version + (old.date ? " " + old.date : "") + "\n" +
        (cleanNotes(notes, 900) || "点开查看更新说明。"),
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
  var countries = [app.country || "us", "cn", "tr", "hk", "tw", "jp"];
  var seen = {};
  countries = countries.filter(function (country) {
    if (seen[country]) return false;
    seen[country] = true;
    return true;
  });
  var stateId = "appstore:" + app.id + ":" + (app.country || "us");

  function record(item, notes) {
    if (item.trackName) addAppStoreName(app, item.trackName);
    recordResult(
      stateId,
      app.name.indexOf("App Store ") === 0 && item.trackName ? item.trackName : app.name,
      item.version,
      item.currentVersionReleaseDate ? String(item.currentVersionReleaseDate).slice(0, 10) : "",
      notes || "",
      item.trackViewUrl || "",
      item.artworkUrl512 || item.artworkUrl100 || item.artworkUrl60 || ""
    );
    done();
  }

  // 商店页面数据比 lookup 接口新, 先查页面; 页面解析失败再走 lookup
  function checkPage(index) {
    var country = countries[index];
    fetchText("https://apps.apple.com/" + country + "/app/id" + encodeURIComponent(app.id) + "?l=en-US",
      { "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15", "Accept-Language": "en-US,en;q=0.9" },
      function (pageError, html) {
        var match = !pageError && html ? html.match(/"text":"((?:\\.|[^"\\])*)","style":"overview"[^}]*?"primarySubtitle":"(?:Version|版本) ([^"]+)","secondarySubtitle":"([^"]+)"/) : null;
        if (!match && !pageError && html) {
          var loose = html.match(/primarySubtitle\\?":\\?"(?:Version|版本) ([^"\\]+)/);
          if (loose) {
            var notesMatch = html.match(/"text":"((?:\\.|[^"\\])*)","style":"overview"/);
            var dateMatch = html.match(/secondarySubtitle\\?":\\?"([^"\\]+)/);
            match = [loose[0], notesMatch ? notesMatch[1] : "", loose[1], dateMatch ? dateMatch[1] : ""];
          }
        }
        console.log("[更新监测] " + app.name + " 商店页面 " + country + " " +
          (pageError ? "请求失败 " + pageError : "长度 " + (html ? html.length : 0) + " 解析 " + (match ? match[2] : "失败")));
        if (!match) {
          if (html) {
            var subIndex = html.indexOf("primarySubtitle");
            if (subIndex < 0) subIndex = html.indexOf("Version");
            if (subIndex < 0) subIndex = html.indexOf("版本");
            console.log("[更新监测] " + app.name + " 页面片段 " +
              (subIndex >= 0 ? html.slice(subIndex, subIndex + 160) : html.slice(0, 160)));
          }
          lookup(0, null);
          return;
        }
        var pageNotes = "";
        try { pageNotes = JSON.parse('"' + match[1] + '"'); } catch (e) { pageNotes = ""; }
        var pageDate = new Date(match[3]);
        var pageInfo = {
          version: match[2],
          notes: pageNotes,
          date: isNaN(pageDate.getTime()) ? "" : pageDate.toISOString(),
          country: country
        };
        var oldState = state[stateId];
        if (oldState && oldState.version && compareVersion(pageInfo.version, oldState.version) <= 0) {
          recordResult(stateId, app.name, pageInfo.version,
            pageInfo.date ? pageInfo.date.slice(0, 10) : "", pageInfo.notes,
            "https://apps.apple.com/" + country + "/app/id" + app.id, "");
          done();
          return;
        }
        // 有新版或首次记录: 再查 lookup 拿名称/图标/中文说明, 版本以页面为准
        lookup(0, pageInfo);
      });
  }

  function lookup(index, pageInfo) {
    var country = countries[index];
    var url = "https://itunes.apple.com/lookup?id=" + encodeURIComponent(app.id) +
      "&country=" + encodeURIComponent(country);
    fetchJson(url, { "User-Agent": "Quantumult X Update Watch" }, function (error, data) {
      var item = !error && data && data.results ? data.results[0] : null;
      var notes, chinese;
      if (!item || !item.version) {
        if (index + 1 < countries.length) {
          lookup(index + 1, pageInfo);
          return;
        }
        if (pageInfo) {
          record({
            version: pageInfo.version,
            releaseNotes: pageInfo.notes,
            currentVersionReleaseDate: pageInfo.date,
            trackViewUrl: "https://apps.apple.com/" + pageInfo.country + "/app/id" + app.id
          }, pageInfo.notes);
          return;
        }
        errors.push(app.name + ": App Store 未返回版本");
        done();
        return;
      }
      if (country !== (app.country || "us")) {
        console.log("[更新监测] " + app.name + " 已改用 " + country + " 区查询");
      }
      if (pageInfo && compareVersion(pageInfo.version, item.version) > 0) {
        console.log("[更新监测] " + app.name + " 商店页面版本 " + pageInfo.version + " 高于 lookup " + item.version);
        item.version = pageInfo.version;
        item.releaseNotes = pageInfo.notes;
        if (pageInfo.date) item.currentVersionReleaseDate = pageInfo.date;
      }
      notes = item.releaseNotes || "";
      chinese = (notes.match(/[\u4e00-\u9fff]/g) || []).length;
      if (chinese > 3 || country === "cn") {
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

  checkPage(0);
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

function md5(input) {
  function rl(n, c) { return (n << c) | (n >>> (32 - c)); }
  function add(x, y) {
    var l = (x & 0xffff) + (y & 0xffff);
    var m = (x >> 16) + (y >> 16) + (l >> 16);
    return (m << 16) | (l & 0xffff);
  }
  function ff(a, b, c, d, x, s, t) { return add(rl(add(add(a, (b & c) | (~b & d)), add(x, t)), s), b); }
  function gg(a, b, c, d, x, s, t) { return add(rl(add(add(a, (b & d) | (c & ~d)), add(x, t)), s), b); }
  function hh(a, b, c, d, x, s, t) { return add(rl(add(add(a, b ^ c ^ d), add(x, t)), s), b); }
  function ii(a, b, c, d, x, s, t) { return add(rl(add(add(a, c ^ (b | ~d)), add(x, t)), s), b); }
  var bytes = unescape(encodeURIComponent(input));
  var words = [];
  var i;
  for (i = 0; i < bytes.length; i++) {
    words[i >> 2] |= bytes.charCodeAt(i) << ((i % 4) * 8);
  }
  words[bytes.length >> 2] |= 0x80 << ((bytes.length % 4) * 8);
  words[(((bytes.length + 8) >> 6) << 4) + 14] = bytes.length * 8;
  var a = 1732584193, b = -271733879, c = -1732584194, d = 271733878;
  for (i = 0; i < words.length; i += 16) {
    var oa = a, ob = b, oc = c, od = d;
    a = ff(a, b, c, d, words[i] || 0, 7, -680876936);
    d = ff(d, a, b, c, words[i + 1] || 0, 12, -389564586);
    c = ff(c, d, a, b, words[i + 2] || 0, 17, 606105819);
    b = ff(b, c, d, a, words[i + 3] || 0, 22, -1044525330);
    a = ff(a, b, c, d, words[i + 4] || 0, 7, -176418897);
    d = ff(d, a, b, c, words[i + 5] || 0, 12, 1200080426);
    c = ff(c, d, a, b, words[i + 6] || 0, 17, -1473231341);
    b = ff(b, c, d, a, words[i + 7] || 0, 22, -45705983);
    a = ff(a, b, c, d, words[i + 8] || 0, 7, 1770035416);
    d = ff(d, a, b, c, words[i + 9] || 0, 12, -1958414417);
    c = ff(c, d, a, b, words[i + 10] || 0, 17, -42063);
    b = ff(b, c, d, a, words[i + 11] || 0, 22, -1990404162);
    a = ff(a, b, c, d, words[i + 12] || 0, 7, 1804603682);
    d = ff(d, a, b, c, words[i + 13] || 0, 12, -40341101);
    c = ff(c, d, a, b, words[i + 14] || 0, 17, -1502002290);
    b = ff(b, c, d, a, words[i + 15] || 0, 22, 1236535329);
    a = gg(a, b, c, d, words[i + 1] || 0, 5, -165796510);
    d = gg(d, a, b, c, words[i + 6] || 0, 9, -1069501632);
    c = gg(c, d, a, b, words[i + 11] || 0, 14, 643717713);
    b = gg(b, c, d, a, words[i] || 0, 20, -373897302);
    a = gg(a, b, c, d, words[i + 5] || 0, 5, -701558691);
    d = gg(d, a, b, c, words[i + 10] || 0, 9, 38016083);
    c = gg(c, d, a, b, words[i + 15] || 0, 14, -660478335);
    b = gg(b, c, d, a, words[i + 4] || 0, 20, -405537848);
    a = gg(a, b, c, d, words[i + 9] || 0, 5, 568446438);
    d = gg(d, a, b, c, words[i + 14] || 0, 9, -1019803690);
    c = gg(c, d, a, b, words[i + 3] || 0, 14, -187363961);
    b = gg(b, c, d, a, words[i + 8] || 0, 20, 1163531501);
    a = gg(a, b, c, d, words[i + 13] || 0, 5, -1444681467);
    d = gg(d, a, b, c, words[i + 2] || 0, 9, -51403784);
    c = gg(c, d, a, b, words[i + 7] || 0, 14, 1735328473);
    b = gg(b, c, d, a, words[i + 12] || 0, 20, -1926607734);
    a = hh(a, b, c, d, words[i + 5] || 0, 4, -378558);
    d = hh(d, a, b, c, words[i + 8] || 0, 11, -2022574463);
    c = hh(c, d, a, b, words[i + 11] || 0, 16, 1839030562);
    b = hh(b, c, d, a, words[i + 14] || 0, 23, -35309556);
    a = hh(a, b, c, d, words[i + 1] || 0, 4, -1530992060);
    d = hh(d, a, b, c, words[i + 4] || 0, 11, 1272893353);
    c = hh(c, d, a, b, words[i + 7] || 0, 16, -155497632);
    b = hh(b, c, d, a, words[i + 10] || 0, 23, -1094730640);
    a = hh(a, b, c, d, words[i + 13] || 0, 4, 681279174);
    d = hh(d, a, b, c, words[i] || 0, 11, -358537222);
    c = hh(c, d, a, b, words[i + 3] || 0, 16, -722521979);
    b = hh(b, c, d, a, words[i + 6] || 0, 23, 76029189);
    a = hh(a, b, c, d, words[i + 9] || 0, 4, -640364487);
    d = hh(d, a, b, c, words[i + 12] || 0, 11, -421815835);
    c = hh(c, d, a, b, words[i + 15] || 0, 16, 530742520);
    b = hh(b, c, d, a, words[i + 2] || 0, 23, -995338651);
    a = ii(a, b, c, d, words[i] || 0, 6, -198630844);
    d = ii(d, a, b, c, words[i + 7] || 0, 10, 1126891415);
    c = ii(c, d, a, b, words[i + 14] || 0, 15, -1416354905);
    b = ii(b, c, d, a, words[i + 5] || 0, 21, -57434055);
    a = ii(a, b, c, d, words[i + 12] || 0, 6, 1700485571);
    d = ii(d, a, b, c, words[i + 3] || 0, 10, -1894986606);
    c = ii(c, d, a, b, words[i + 10] || 0, 15, -1051523);
    b = ii(b, c, d, a, words[i + 1] || 0, 21, -2054922799);
    a = ii(a, b, c, d, words[i + 8] || 0, 6, 1873313359);
    d = ii(d, a, b, c, words[i + 15] || 0, 10, -30611744);
    c = ii(c, d, a, b, words[i + 6] || 0, 15, -1560198380);
    b = ii(b, c, d, a, words[i + 13] || 0, 21, 1309151649);
    a = ii(a, b, c, d, words[i + 4] || 0, 6, -145523070);
    d = ii(d, a, b, c, words[i + 11] || 0, 10, -1120210379);
    c = ii(c, d, a, b, words[i + 2] || 0, 15, 718787259);
    b = ii(b, c, d, a, words[i + 9] || 0, 21, -343485551);
    a = add(a, oa); b = add(b, ob); c = add(c, oc); d = add(d, od);
  }
  function hex(n) {
    var out = "";
    for (var j = 0; j < 4; j++) {
      var byteValue = (n >> (j * 8)) & 255;
      out += (byteValue < 16 ? "0" : "") + byteValue.toString(16);
    }
    return out;
  }
  return hex(a) + hex(b) + hex(c) + hex(d);
}

function translateBaidu(text, done) {
  var appId = trimText(getPref(["@updateWatch.baiduAppId"]));
  var key = trimText(getPref(["@updateWatch.baiduKey"]));
  if (!appId || !key) {
    done(null);
    return;
  }
  var salt = String(Date.now());
  var sign = md5(appId + text + salt + key);
  var body = "q=" + encodeURIComponent(text) + "&from=auto&to=zh&appid=" +
    encodeURIComponent(appId) + "&salt=" + salt + "&sign=" + sign;
  $task.fetch({
    url: "https://fanyi-api.baidu.com/api/trans/vip/translate",
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body
  }).then(function (response) {
    var data = parseJson(response && response.body ? response.body : "");
    var translated = "";
    var i;
    if (data && data.trans_result) {
      for (i = 0; i < data.trans_result.length; i++) {
        if (data.trans_result[i] && data.trans_result[i].dst) {
          translated += (translated ? "\n" : "") + data.trans_result[i].dst;
        }
      }
    }
    if (!response || response.statusCode < 200 || response.statusCode >= 300 || !trimText(translated)) {
      console.log("[更新监测] 百度翻译失败 HTTP " + (response ? response.statusCode : "?") +
        (data && data.error_code ? " " + data.error_code : ""));
      done(null);
      return;
    }
    done(trimText(translated));
  }, function (reason) {
    console.log("[更新监测] 百度翻译失败 " + (reason && reason.error ? reason.error : "请求失败"));
    done(null);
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
  var prefix = "";
  var notes = value;
  var splitAt = value.indexOf("\n");
  var chinese, letters;
  // 正文第一行是中文的「旧版:...」, 若整段送翻译, 自动检测会判成中文,
  // 中译中原样返回, 后面的英文说明就不会被翻译。只翻译说明部分。
  if (splitAt > 0 && value.slice(0, splitAt).indexOf("旧版:") === 0) {
    prefix = value.slice(0, splitAt + 1);
    notes = value.slice(splitAt + 1);
  }
  chinese = (notes.match(/[\u4e00-\u9fff]/g) || []).length;
  letters = (notes.match(/[A-Za-z]/g) || []).length;
  if (!notes || letters < 3 || (chinese > 20 && chinese * 2 > letters)) {
    done(value);
    return;
  }
  function accept(translated) {
    return translated && trimText(translated) !== trimText(notes);
  }
  translateBaidu(notes, function (baiduTranslated) {
    if (accept(baiduTranslated)) { done(prefix + baiduTranslated); return; }
  translateLibre(notes, function (libreTranslated) {
    if (accept(libreTranslated)) { done(prefix + libreTranslated); return; }
    translateYoudao(notes, function (youdaoTranslated) {
      if (accept(youdaoTranslated)) { done(prefix + youdaoTranslated); return; }
      translateMicrosoft(notes, function (translated) {
        if (accept(translated)) { done(prefix + translated); return; }
        translateGoogle(notes, function (googleTranslated) {
          if (accept(googleTranslated)) { done(prefix + googleTranslated); return; }
          translateMyMemory(notes, function (myMemoryTranslated) {
            done(prefix + (accept(myMemoryTranslated) ? myMemoryTranslated : notes));
          });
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
  var queue = [];
  setBoxValue(JSON.stringify(state), STATE_KEY);

  if (errors.length) console.log("[更新监测] 错误: " + errors.join("; "));

  if (duplicateNotices.length) {
    queue.push({
      title: "更新监测",
      subtitle: "已去除重复项",
      body: "以下重复添加的项目已自动去除:\n" + duplicateNotices.join("\n"),
      url: "",
      icon: ""
    });
  }
  queue = queue.concat(updateMessages);

  sendMessages(queue, 0, function () {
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
  });
}

var jobsRunning = 0;
var jobsFinished = false;
function runNextJob() {
  while (jobsRunning < 6 && jobIndex < jobs.length) {
    var job = jobs[jobIndex++];
    jobsRunning++;
    job(function () {
      jobsRunning--;
      runNextJob();
    });
  }
  if (!jobsFinished && jobIndex >= jobs.length && jobsRunning === 0) {
    jobsFinished = true;
    finish();
  }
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
