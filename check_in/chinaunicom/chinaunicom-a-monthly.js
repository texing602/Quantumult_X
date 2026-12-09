// Quantumult X - 联通流量报告计算 a 账号位 (第二个号, 不改原 10010.js)
// 读原脚本存在 BoxJS 的数据 @a.10010v4.vars
// 只算通用 (免流已去掉): 本月已用, 剩余, 过去日均, 剩余日均, 扣350G结转后剩余日均
// task_local: 5 */6 * * * https://raw.githubusercontent.com/texing602/Quantumult_X/main/check_in/chinaunicom/chinaunicom-a-monthly.js, tag=联通流量报告a, enabled=true

function parseMaybeJson(value) {
  if (!value) return null;
  if (typeof value === "object") return value;
  try { return JSON.parse(value); } catch (e) { return null; }
}

function toGB(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "object") {
    if (value.raw !== undefined) return toGB(value.raw);
    if (value.value !== undefined) return toGB(value.value);
    return null;
  }
  if (typeof value === "number") {
    // raw 数值按 MB 处理 (原脚本最小用量阈值单位也是 M)
    return value / 1024;
  }
  var text = String(value).replace(/,/g, "").trim();
  var match = text.match(/(-?[0-9]+(?:\.[0-9]+)?)\s*([KMGT]?B?)/i);
  if (!match) return null;
  var num = parseFloat(match[1]);
  var unit = (match[2] || "").toUpperCase();
  if (unit.indexOf("T") === 0) return num * 1024;
  if (unit.indexOf("G") === 0) return num;
  if (unit.indexOf("M") === 0) return num / 1024;
  if (unit.indexOf("K") === 0) return num / 1048576;
  // 无单位的数字字符串按 MB 处理
  return num / 1024;
}

function collect(obj, path, out) {
  if (!obj || typeof obj !== "object") return;
  for (var key in obj) {
    if (!Object.prototype.hasOwnProperty.call(obj, key)) continue;
    var value = obj[key];
    var full = path ? path + "." + key : key;
    out[full] = value;
    if (value && typeof value === "object") collect(value, full, out);
  }
}

function findValue(flat, group, field) {
  // 优先 raw 数值, 其次普通值; 兼容扁平键和嵌套对象
  var candidates = [
    group + "." + field + ".raw",
    group + "." + field,
    "[" + group + "." + field + "].raw",
    "[" + group + "." + field + "]"
  ];
  var i, key;
  for (i = 0; i < candidates.length; i++) {
    if (flat[candidates[i]] !== undefined) {
      var gb = toGB(flat[candidates[i]]);
      if (gb !== null) return gb;
    }
  }
  for (key in flat) {
    if (key.indexOf(group) !== -1 && key.indexOf(field) !== -1) {
      var value = toGB(flat[key]);
      if (value !== null) return value;
    }
  }
  return null;
}

function fmt(gb) {
  if (gb === null || gb === undefined || isNaN(gb)) return "?";
  if (Math.abs(gb) >= 1) return gb.toFixed(2) + "G";
  return Math.round(gb * 1024) + "M";
}

var raw = $prefs.valueForKey("@a.10010v4.vars")
  || $prefs.valueForKey("@a.10010v4")
  || $prefs.valueForKey("a.10010v4.vars")
  || "";
var data = parseMaybeJson(raw);
if (!data) {
  // BoxJS 实际存法: 根键 a -> 10010v4 -> vars(扁平键 JSON 字符串)
  var rootData = parseMaybeJson($prefs.valueForKey("a") || "");
  if (rootData && rootData["10010v4"]) {
    data = parseMaybeJson(rootData["10010v4"].vars) || rootData["10010v4"];
  }
}
if (!data) {
  $notify("联通流量报告(a)", "没读到原脚本数据", "先让联通余量(a)任务跑一次");
  $done({});
} else {
  var flat = {};
  collect(data, "", flat);
  var now = new Date();
  var day = now.getDate();
  var daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  // 过完这天才算过去: 过去天数不含今天, 剩余天数含今天
  var pastDays = day - 1;
  var remainDays = daysInMonth - pastDays;
  var groups = [
    { label: "通用", key: "通用有限" }
  ];
  var lines = [];
  var i;
  for (i = 0; i < groups.length; i++) {
    var total = findValue(flat, groups[i].key, "总");
    var remain = findValue(flat, groups[i].key, "剩余");
    var used = findValue(flat, groups[i].key, "已用");
    if (used === null && total !== null && remain !== null) used = total - remain;
    if (remain === null && total !== null && used !== null) remain = total - used;
    if (used === null && remain === null) {
      lines.push(groups[i].label + " 无数据");
      continue;
    }
    var pastAvg = used !== null ? used / Math.max(pastDays, 1) : null;
    var remainAvg = remain !== null ? remain / remainDays : null;
    // 350G 可结转下月, 扣掉后才是本月要用的量
    var carryOver = 350;
    var remainAfterCarry = remain !== null ? Math.max(remain - carryOver, 0) : null;
    var remainAvgAfterCarry = remainAfterCarry !== null ? remainAfterCarry / remainDays : null;
    lines.push(pastDays + "天已用" + fmt(used) + " 剩 " + fmt(remain));
    lines.push(pastDays + "天日均 " + fmt(pastAvg) + " " + remainDays + "天剩余日均 " + fmt(remainAvg));
    lines.push("350G结转" + remainDays + "天剩余日均" + fmt(remainAvgAfterCarry));
  }
  var pkgName = flat["[套餐]"] || flat["套餐"] || "联通流量报告";
  $notify(String(pkgName), "联通流量报告(a)", lines.join("\n"));
  $done({});
}
