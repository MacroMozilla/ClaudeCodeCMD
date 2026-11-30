/* ClaudeCodeCMD — Claude Code 内置命令速查表。
   这个文件里不含任何具体命令内容：文案、分组、顺序、标签全部来自 commands.json。 */

(function () {
  "use strict";

  var DATA = null;
  var STATE = { kind: "all", query: "" };
  var flashTimer = null;

  // ── 工具 ────────────────────────────────────────────

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  /* 先转义再做行内标记，内容里的尖括号不会变成标签 */
  /* 命令名（含别名）→ 它所在那一行的锚点。说明里提到别的命令就能点过去。 */
  var CMD_INDEX = null;
  function cmdIndex() {
    if (CMD_INDEX) return CMD_INDEX;
    CMD_INDEX = {};
    ((DATA && DATA.builtins && DATA.builtins.items) || []).forEach(function (it) {
      CMD_INDEX[it.command] = it.command;
      (it.aliases || []).forEach(function (a) { CMD_INDEX[a] = it.command; });
    });
    return CMD_INDEX;
  }

  function inline(s) {
    var idx = cmdIndex();
    return esc(s)
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/`([^`]+)`/g, function (_, t) {
        var to = idx[t];
        return to
          ? '<a class="cmd-link" href="#' + slug(to) + '" title="跳到 ' + to + '"><code>' + t + "</code></a>"
          : "<code>" + t + "</code>";
      });
  }

  function el(html) {
    var t = document.createElement("template");
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  }
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }

  /* 命令名 -> DOM id，斜杠不能直接进 id */
  function slug(cmd) { return "bi-" + cmd.replace(/^\//, ""); }

  function writeClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var ta = document.createElement("textarea");
      ta.value = text; ta.setAttribute("readonly", "");
      ta.style.cssText = "position:fixed;top:0;left:0;opacity:0;";
      document.body.appendChild(ta);
      ta.select(); ta.setSelectionRange(0, ta.value.length);
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      ok ? resolve() : reject(new Error("execCommand failed"));
    });
  }

  /* 按钮自己变「已复制 ✓」，两秒后恢复。不弹 toast，不跳转。
     展开行里的写法按钮带着命令和备注，所以只换掉它的状态标签，不动命令本身。 */
  function handleCopy(btn) {
    if (btn.dataset.busy === "1") return;
    var label = btn.querySelector(".var-state") || btn;
    var original = label.innerHTML;
    btn.dataset.busy = "1";
    writeClipboard(btn.dataset.copy).then(function () {
      label.textContent = DATA.ui.copied; btn.classList.add("done");
    }).catch(function () {
      label.textContent = DATA.ui.copyFailed; btn.classList.add("failed");
    }).then(function () {
      setTimeout(function () {
        label.innerHTML = original;
        btn.classList.remove("done", "failed");
        btn.dataset.busy = "0";
      }, 2000);
    });
  }

  // ── ① 内置命令主表 ─────────────────────────────────

  /* 复制紧挨着命令名 —— 看到哪条就在原地复制，不用把视线甩到行尾 */
  var BI_COLS = [
    { key: "colToggle",  cls: "c-bitog" },
    { key: "colCommand", cls: "c-bicmd" },
    { key: "colCopy",    cls: "c-bicopy" },
    { key: "colPairs",   cls: "c-bipairs" },
    { key: "colPurpose", cls: "c-bipurpose" }
  ];

  function kindLabel(k) {
    var ui = DATA.ui;
    return k === "skill" ? ui.builtinKindSkill
         : k === "workflow" ? ui.builtinKindWorkflow
         : ui.kindBuiltin;
  }

  function renderBuiltinHead() {
    $("#table-head").innerHTML = BI_COLS.map(function (c) {
      return '<th class="' + c.cls + '">' + esc(DATA.ui[c.key]) + "</th>";
    }).join("");
  }

  /* 配对写成一串：前面的 → 自己（高亮）→ 后面的。同一侧有几条就用「/」并列。
     悬停看为什么这么配，点别的命令跳过去。 */
  function pairCell(it) {
    var ui = DATA.ui, p = it.pairs || {};
    var before = p.before || [], after = p.after || [];
    if (!before.length && !after.length) return '<span class="bi-dash">—</span>';
    var link = function (x, label) {
      return '<a class="pair-mini" href="#' + esc(slug(x.command)) + '" title="' +
        esc(label + "：" + x.why) + '">' + esc(x.command) + "</a>";
    };
    var side = function (list, label) {
      return list.map(function (x) { return link(x, label); }).join('<span class="pair-or"> / </span>');
    };
    var arr = '<span class="arr"> → </span>';
    var out = "";
    if (before.length) out += side(before, ui.pairsBefore) + arr;
    out += '<span class="pair-self">' + esc(it.command) + "</span>";
    if (after.length) out += arr + side(after, ui.pairsAfter);
    return '<span class="pair-chain">' + out + "</span>";
  }

  function renderBuiltinRow(it) {
    var ui = DATA.ui;
    // 别名和旧名不单独占一行，写在说明后面
    var extra = [];
    if ((it.aliases || []).length) {
      extra.push('<span class="bi-aka">' + esc(ui.aliasLabel) + " " + it.aliases.map(function (a) {
        return '<code class="bi-alias">' + esc(a) + "</code>";
      }).join(" ") + "</span>");
    }
    if (it.formerName) {
      extra.push('<span class="bi-aka">' + esc(ui.formerLabel) + ' <code class="bi-alias former">' +
                 esc(it.formerName) + "</code></span>");
    }
    var offtable = it.source && it.source !== "table"
      ? '<span class="bi-alias offtable" title="' + esc(it.source) + '">' + esc(ui.offTableLabel) + "</span>"
      : "";
    var kind = it.kind !== "builtin"
      ? '<span class="kind-tag k-' + esc(it.kind) + '">' + esc(kindLabel(it.kind)) + "</span>" : "";
    var nv = (it.variants || []).length;
    // 展开按钮单独占最前面一列（第 0 列），没有可展开写法的行这一格空着；命令第 1 列，复制第 2 列
    var toggle = nv
      ? '<button type="button" class="var-toggle" aria-expanded="false" aria-controls="' +
          esc(slug(it.command)) + '-v">' + esc(ui.variantsToggle.replace("{n}", nv + 1)) + "</button>"
      : "";

    return el(
      '<tr class="cmd-row bi-row' + (nv ? " has-var" : "") + '" id="' + esc(slug(it.command)) +
        '" data-kind="' + esc(it.kind) + '" data-off="' + (offtable ? "1" : "0") + '">' +
        '<td class="c-bitog">' + toggle + "</td>" +
        '<td class="c-bicmd" title="' + esc(it.command + (it.args ? " " + it.args : "")) + '">' +
          '<code class="bi-name">' + esc(it.command) + "</code>" +
          (it.args ? '<span class="bi-args">' + esc(it.args).replace(/\|/g, "|<wbr>") + "</span>" : "") +
          kind + offtable + "</td>" +
        '<td class="c-bicopy">' +
          '<button type="button" class="mini-btn" data-copy="' + esc(it.command) +
            '" title="' + esc(ui.copyCmdHint) + '" data-label="' + esc(ui.copyCmd) + '">' +
            esc(ui.copyCmd) + "</button></td>" +
        '<td class="c-bipairs">' + pairCell(it) + "</td>" +
        '<td class="c-bipurpose">' + inline(it.purpose) + (extra.length ? " " + extra.join(" ") : "") + "</td>" +
      "</tr>"
    );
  }

  /* 展开行：这条命令配上各种固定参数的完整写法，按顺序一条一行，点哪条复制哪条。
     每条按主表的列对齐：命令在第一列、「复制」在第二列、备注在后面 —— 和上面那行一个节奏。
     第一条永远是不带参数的本体，免得展开后还得回到上面那行去复制。 */
  function renderVariantRow(it) {
    var ui = DATA.ui;
    var all = [{ cmd: it.command, note: ui.variantsBase }].concat(it.variants);
    return el(
      '<tr class="bi-var" id="' + esc(slug(it.command)) + '-v" hidden><td colspan="5">' +
        '<div class="var-anim"><div class="var-inner">' +
        '<p class="var-hint">' + esc(ui.variantsHint) + "</p>" +
        '<div class="var-list">' + all.map(function (v, i) {
          return '<button type="button" class="var-btn" style="--i:' + Math.min(i, 14) +
            '" data-copy="' + esc(v.cmd) + '" title="' +
            esc(ui.copyCmdHint) + '"><code class="var-cmd">' + esc(v.cmd) + "</code>" +
            '<span class="var-state">' + esc(ui.copyCmd) + "</span>" +
            '<span class="var-note">' + (v.note ? esc(v.note) : "") + "</span></button>";
        }).join("") + "</div>" +
      "</div></div></td></tr>"
    );
  }

  /* 展开 / 收起带动画：先取消 hidden 让它占位，下一帧加 .is-open，高度从 0 滑到内容高。
     收起时反过来，等动画走完再 hidden。不用 transitionend —— 关了动画（减少动态效果）时它不触发。 */
  var VAR_MS = 260;
  function toggleVariants(row, open) {
    var sub = document.getElementById(row.id + "-v");
    if (!sub) return;
    if (open === undefined) open = !row.classList.contains("open");
    row.classList.toggle("open", open);
    var t = row.querySelector(".var-toggle");
    if (t) t.setAttribute("aria-expanded", String(open));
    clearTimeout(sub._t);
    if (open) {
      sub.hidden = false;
      sub.offsetHeight; // 强制回流，保证从收起状态开始过渡
      sub.classList.add("is-open");
    } else {
      sub.classList.remove("is-open");
      sub._t = setTimeout(function () { if (!row.classList.contains("open")) sub.hidden = true; }, VAR_MS);
    }
  }

  function renderBuiltins() {
    var b = DATA.builtins, ui = DATA.ui, body = $("#builtin-body");

    $("#builtin-lead").innerHTML = inline(ui.builtinLead);

    (b.groups || []).forEach(function (g, gi) {
      var rows = b.items.filter(function (it) { return it.group === g.title; });
      if (!rows.length) return;
      var card = el(
        '<section class="group-card" data-group="' + esc(g.title) + '" id="g-' +
          esc(g.title.replace(/[^\w一-鿿]/g, "")) + '">' +
          '<header class="gc-head">' +
            '<span class="gc-n">' + (gi + 1) + "</span>" +
            '<h2 class="gc-title">' + esc(g.title) + "</h2>" +
            '<span class="gc-count">' + rows.length + " 条</span>" +
            '<span class="gc-why">' + esc(g.why) + "</span>" +
          "</header>" +
          '<table class="bi-table"><colgroup>' +
            '<col class="w-bitog"><col class="w-bicmd"><col class="w-bicopy"><col class="w-bipairs"><col class="w-bipurpose">' +
          "</colgroup><tbody></tbody></table>" +
        "</section>"
      );
      var tb = card.querySelector("tbody");
      rows.forEach(function (it) {
        tb.appendChild(renderBuiltinRow(it));
        if ((it.variants || []).length) tb.appendChild(renderVariantRow(it));
      });
      body.appendChild(card);
    });

    $("#builtin-authority").innerHTML =
      "⚠️ " + ui.builtinAuthority +
      ' <a href="' + esc(b.officialDocs) + '" rel="noopener">' + esc(ui.builtinDocsLink) + "</a><br>" +
      '<span class="builtin-based">' + esc(ui.builtinBasedOn) + "：" + esc(b.basedOn) + "。" +
      esc(b.caveat) + "</span>";
  }

  /* 分组跳转条：111 行时这是主要导航方式 */
  function renderGroupJump() {
    var b = DATA.builtins, host = $("#group-jump"), html = [];
    html.push('<span class="fs-lead">' + esc(DATA.ui.groupJumpLead) + "</span>");
    (b.groups || []).forEach(function (g) {
      var n = b.items.filter(function (it) { return it.group === g.title; }).length;
      if (!n) return;
      html.push('<a class="fs-step" href="#g-' + esc(g.title.replace(/[^\w一-鿿]/g, "")) +
        '" title="' + esc(g.why) + '">' + esc(g.title) +
        '<span class="fs-n">' + n + "</span></a>");
    });
    host.innerHTML = html.join("");
  }

  // ── 筛选与搜索（作用于内置命令主表）──────────────

  function haystack(it) {
    if (!it._hay) {
      it._hay = [it.command, it.purpose, it.group, it.args || "", it.formerName || ""]
        .concat(it.aliases || [])
        .concat((it.variants || []).map(function (v) { return v.cmd + " " + (v.note || ""); }))
        .join(" ").toLowerCase();
    }
    return it._hay;
  }

  function apply() {
    var b = DATA.builtins, shown = 0;
    b.items.forEach(function (it) {
      var ok = true;
      if (STATE.kind === "offtable") ok = (it.source && it.source !== "table");
      else if (STATE.kind !== "all") ok = it.kind === STATE.kind;
      if (ok && STATE.query) ok = haystack(it).indexOf(STATE.query) !== -1;
      var row = document.getElementById(slug(it.command));
      if (row) row.hidden = !ok;
      // 展开行跟着主行走：主行被筛掉就一起藏；回来时保持原来的展开状态
      var sub = document.getElementById(slug(it.command) + "-v");
      if (sub) {
        var vis = ok && row.classList.contains("open");
        sub.hidden = !vis;
        sub.classList.toggle("is-open", vis);
      }
      if (ok) shown++;
    });

    (b.groups || []).forEach(function (g) {
      var any = b.items.some(function (it) {
        if (it.group !== g.title) return false;
        var r = document.getElementById(slug(it.command));
        return r && !r.hidden;
      });
      var card = $('section.group-card[data-group="' + g.title + '"]');
      if (card) card.hidden = !any;
    });

    $("#empty-state").hidden = shown !== 0;
    if (shown === 0) $("#empty-state").textContent = DATA.ui.noResults;
    $("#search-clear").hidden = STATE.query === "";
    $$(".filter").forEach(function (btn) {
      btn.setAttribute("aria-pressed", String(btn.dataset.filter === STATE.kind));
    });
  }

  function renderFilters() {
    var b = DATA.builtins, ui = DATA.ui, host = $("#filters");
    var counts = { all: b.items.length, builtin: 0, skill: 0, workflow: 0, offtable: 0 };
    b.items.forEach(function (it) {
      counts[it.kind] = (counts[it.kind] || 0) + 1;
      if (it.source && it.source !== "table") counts.offtable++;
    });
    var opts = [
      { id: "all",      label: ui.filterAll },
      { id: "builtin",  label: ui.kindBuiltin },
      { id: "skill",    label: ui.builtinKindSkill },
      { id: "workflow", label: ui.builtinKindWorkflow },
      { id: "offtable", label: ui.offTableLabel }
    ];
    opts.forEach(function (o) {
      if (!counts[o.id]) return;
      host.appendChild(el('<button type="button" class="filter" data-filter="' + esc(o.id) +
        '" aria-pressed="' + (o.id === "all") + '">' + esc(o.label) +
        '<span class="n">' + counts[o.id] + "</span></button>"));
    });
    host.addEventListener("click", function (e) {
      var btn = e.target.closest(".filter");
      if (!btn) return;
      STATE.kind = btn.dataset.filter;
      apply();
    });
  }

  // ── 杂项 ────────────────────────────────────────────

  /* 顶栏摊满宽度之后，分组条在宽屏上少折一两行，顶栏高度就跟着视口变。
     列名那一行是 sticky 的，偏移写死就会在宽屏露一条缝或压住内容 —— 实测写进 CSS 变量。 */
  function trackHeaderHeight() {
    var header = $(".site-header");
    if (!header) return;
    var set = function () {
      document.documentElement.style.setProperty(
        "--header-h", Math.round(header.getBoundingClientRect().height) + "px");
    };
    set();
    if (window.ResizeObserver) new ResizeObserver(set).observe(header);
    else window.addEventListener("resize", set, { passive: true });
  }

  function renderChrome() {
    var m = DATA.meta;
    $("#site-tagline").textContent = m.tagline;
    $("#search").placeholder = DATA.ui.searchPlaceholder;
    $("#disclaimer").textContent = m.disclaimer;
    $("#version").textContent = "v" + m.contentVersion + " · " + m.updated;
    document.title = m.name + " · " + m.tagline;

    DATA.sections.forEach(function (s) {
      var node = $("#sec-" + s.id);
      if (!node) return;
      var i = $(".sec-index", node), t = $(".sec-title", node), b = $(".sec-subtitle", node);
      if (i) i.textContent = s.index;
      if (t) t.textContent = s.title;
      if (b) b.textContent = s.subtitle;
    });

    $("#sources").innerHTML = esc(DATA.ui.sourcesLabel) + "：" + m.sources.map(function (s) {
      return '<a href="' + esc(s.url) + '" rel="noopener">' + esc(s.title) + "</a>（" +
             esc(DATA.ui.checkedOn) + " " + esc(s.checkedOn) + "）";
    }).join(" · ");
  }

  var DOWN = null;
  document.addEventListener("pointerdown", function (e) { DOWN = { x: e.clientX, y: e.clientY }; }, true);
  function dragged(e) {
    // detail 0 = 键盘回车 / 程序触发的点击，没有按下的位置可比，不算拖动
    if (!e.detail || !DOWN) return false;
    return Math.abs(e.clientX - DOWN.x) > 6 || Math.abs(e.clientY - DOWN.y) > 6;
  }

  /* 列宽按内容量：命令、复制、配对三列各取本列最长那条的自然宽度，说明列拿剩下的。
     这样每列内容到下一列之间只剩单元格内边距，间隔一致；宽屏多出来的空间全给说明。
     个别特别长的（比第二长还长 30% 以上，如 /code-review 那串参数）不撑宽整列，在格子里折行，完整显示。
     说明列至少留 28rem，保证说明在电脑宽度下不超过两行；不够时命令列和配对列按比例让出来、折行。 */
  function measureColumns() {
    var t = el('<table class="bi-table col-measure" aria-hidden="true"><tbody></tbody></table>');
    var tb = t.querySelector("tbody");
    $$("#builtin-body tr.bi-row").forEach(function (r) {
      var c = r.cloneNode(true);
      c.removeAttribute("id"); c.hidden = false; c.className = "bi-row";
      c.querySelector("td.c-bipurpose").innerHTML = "";
      tb.appendChild(c);
    });
    $("#builtin-body").appendChild(t);
    var out = {};
    ["c-bitog", "c-bicmd", "c-bicopy", "c-bipairs"].forEach(function (k) {
      var ws = $$("td." + k, tb).map(function (td) {
        if (!td.offsetWidth) return 0;
        var rg = document.createRange(); rg.selectNodeContents(td);
        var right = -Infinity, rects = rg.getClientRects();
        Array.prototype.forEach.call(rects, function (x) { if (x.width) right = Math.max(right, x.right); });
        if (right === -Infinity) return 0;
        var cs = getComputedStyle(td), box = td.getBoundingClientRect();
        return Math.ceil(right - box.left + parseFloat(cs.paddingRight));
      }).sort(function (a, b) { return b - a; });
      while (ws.length > 1 && ws[0] > ws[1] * 1.3) ws.shift();
      out[k] = ws[0] || 0;
    });
    // 命令列的下限：最长的命令名（不折行）+ 两侧内边距
    var cell = $("td.c-bicmd", tb), cs = cell && getComputedStyle(cell);
    out.minCmd = cell ? Math.ceil(Math.max.apply(null, $$(".bi-name", tb).map(function (n) {
      return n.getBoundingClientRect().width;
    })) + 8 + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight)) : 0;
    t.remove();
    return out;
  }
  function sizeColumns() {
    var styleEl = $("#col-sizes") || document.head.appendChild(el('<style id="col-sizes"></style>'));
    if (window.matchMedia("(max-width: 44rem)").matches) { styleEl.textContent = ""; return; }
    // 每次都重新量：配对列在 62rem 以下是隐藏的，量出来是 0，不能缓存
    var m = measureColumns();
    var rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    var total = $("#builtin-body").getBoundingClientRect().width;
    var tog = m["c-bitog"], cmd = m["c-bicmd"], copy = m["c-bicopy"], pairs = m["c-bipairs"];
    var room = total - tog - copy - 28 * rem;
    // 只差几个像素（< 3%）就别压：压一点点会让最宽那条折行，反而在列间空出一大块
    if (cmd + pairs > room * 1.03) {
      var k = Math.max(room, 0) / (cmd + pairs);
      cmd = Math.floor(cmd * k); pairs = Math.floor(pairs * k);
    }
    if (cmd < m.minCmd) { pairs = Math.max(pairs - (m.minCmd - cmd), 0); cmd = m.minCmd; }
    styleEl.textContent =
      ":root{--col-tog:" + tog + "px;--col-cmd:" + cmd + "px;--col-copy:" + copy + "px}" +
      "col.w-bitog{width:" + tog + "px}" +
      "col.w-bicmd{width:" + cmd + "px}" +
      "col.w-bicopy{width:" + copy + "px}" +
      (pairs ? "col.w-bipairs{width:" + pairs + "px}" : "");
  }

  // ── 检测更新 ────────────────────────────────────────
  /* 重新拉一次 commands.json（不走缓存），contentVersion 比当前新就从顶部滑下提示条。
     手动点「检测更新」会在按钮上回报结果；另外切回这个标签页、以及每 15 分钟会静默查一次。
     刷新时给页面地址带上 ?v=新版本 —— index.html 本身被 Pages 缓存 10 分钟，普通刷新可能还拿到旧的。 */
  var UPDATE_SEEN = null;
  function newer(a, b) {
    var x = String(a).split("."), y = String(b).split(".");
    for (var i = 0; i < Math.max(x.length, y.length); i++) {
      var d = (parseInt(x[i], 10) || 0) - (parseInt(y[i], 10) || 0);
      if (d) return d > 0;
    }
    return false;
  }
  function checkUpdate(manual) {
    var ui = DATA.ui, btn = $("#check-update");
    if (manual) { btn.disabled = true; btn.textContent = ui.updateChecking; }
    return fetch("commands.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (json) {
        var cur = DATA.meta.contentVersion, next = json.meta && json.meta.contentVersion;
        if (next && newer(next, cur)) {
          showUpdate(json.meta);
          if (manual) flashBtn(btn, ui.updateFoundShort + " v" + next, "found");
        } else if (manual) {
          flashBtn(btn, ui.updateUpToDate + " v" + cur + " ✓", "done");
        }
      })
      .catch(function () { if (manual) flashBtn(btn, ui.updateFailed, "failed"); });
  }
  function flashBtn(btn, text, cls) {
    btn.textContent = text; btn.classList.add(cls); btn.disabled = false;
    setTimeout(function () {
      btn.textContent = DATA.ui.updateCheck; btn.classList.remove(cls);
    }, 2600);
  }
  function showUpdate(meta) {
    var ui = DATA.ui, bar = $("#update-banner");
    if (UPDATE_SEEN === meta.contentVersion && !bar.hidden) return;
    UPDATE_SEEN = meta.contentVersion;
    bar.innerHTML =
      '<span class="ub-icon" aria-hidden="true">↻</span>' +
      '<span class="ub-text"><strong>' + esc(ui.updateFound) + " v" + esc(meta.contentVersion) + "</strong>" +
        '<span class="ub-cur">（' + esc(ui.updateCurrent) + " v" + esc(DATA.meta.contentVersion) + "）</span>" +
        (meta.changeNote ? '<span class="ub-note">' + esc(meta.changeNote) + "</span>" : "") +
      "</span>" +
      '<button type="button" class="ub-go">' + esc(ui.updateNow) + "</button>" +
      '<button type="button" class="ub-close" aria-label="' + esc(ui.updateLater) + '" title="' +
        esc(ui.updateLater) + '">×</button>';
    bar.hidden = false;
    bar.offsetHeight;
    bar.classList.add("show");
    $(".ub-go", bar).addEventListener("click", function () {
      location.replace(location.pathname + "?v=" + encodeURIComponent(meta.contentVersion) + location.hash);
    });
    $(".ub-close", bar).addEventListener("click", function () {
      bar.classList.remove("show");
      setTimeout(function () { bar.hidden = true; }, 320);
    });
  }
  function wireUpdate() {
    var btn = $("#check-update");
    btn.textContent = DATA.ui.updateCheck;
    btn.hidden = false;
    btn.addEventListener("click", function () { checkUpdate(true); });
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible") checkUpdate(false);
    });
    setInterval(function () { checkUpdate(false); }, 15 * 60 * 1000);
    // 从提示条刷新过来的，地址上带着 ?v=，用完就去掉
    if (/[?&]v=/.test(location.search)) history.replaceState(null, "", location.pathname + location.hash);
  }

  function wireEvents() {
    document.addEventListener("click", function (e) {
      var btn = e.target.closest("button[data-copy]");
      if (btn) { handleCopy(btn); return; }

      var link = e.target.closest('a[href^="#"]');
      if (!link) {
        // 点有参数写法的那一行（链接、按钮之外的地方）就展开 / 收起；拖选文字不算点击
        // 这一行的任何地方都算（按钮、链接已在上面各自处理）；只有按下后拖动过（在选字）不算
        var row = e.target.closest("tr.bi-row.has-var");
        if (row && (e.target.closest(".var-toggle") || !dragged(e))) toggleVariants(row);
        DOWN = null;
        return;
      }
      var id = decodeURIComponent(link.getAttribute("href").slice(1));
      var target = id && document.getElementById(id);
      if (!target) return;
      e.preventDefault();
      // 目标可能被筛选或搜索藏起来了，先清掉过滤再跳
      if (target.hidden) {
        STATE.kind = "all"; STATE.query = ""; $("#search").value = "";
        apply();
      }
      history.replaceState(null, "", "#" + id);
      target.scrollIntoView({ block: "center" });
      $$("tr.flash").forEach(function (n) { n.classList.remove("flash"); });
      target.classList.add("flash");
      clearTimeout(flashTimer);
      flashTimer = setTimeout(function () { target.classList.remove("flash"); }, 2600);
    });

    var search = $("#search"), t;
    search.addEventListener("input", function () {
      clearTimeout(t);
      t = setTimeout(function () { STATE.query = search.value.trim().toLowerCase(); apply(); }, 120);
    });
    search.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { search.value = ""; STATE.query = ""; apply(); }
    });
    $("#search-clear").addEventListener("click", function () {
      search.value = ""; STATE.query = ""; apply(); search.focus();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "/" && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) {
        e.preventDefault(); search.focus();
      }
    });

    var toTop = $("#to-top");
    window.addEventListener("scroll", function () { toTop.hidden = window.scrollY < 600; }, { passive: true });
    toTop.addEventListener("click", function (e) {
      e.preventDefault(); window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  // ── 启动 ────────────────────────────────────────────

  fetch("commands.json", { cache: "no-cache" })
    .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .then(function (json) {
      DATA = json;
      renderChrome();
      renderFilters();
      renderGroupJump();
      renderBuiltinHead();
      renderBuiltins();
      wireEvents();
      wireUpdate();
      trackHeaderHeight();
      sizeColumns();
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(sizeColumns);
      var rz;
      window.addEventListener("resize", function () { clearTimeout(rz); rz = setTimeout(sizeColumns, 120); }, { passive: true });
      apply();
      if (location.hash) {
        var node = document.getElementById(decodeURIComponent(location.hash.slice(1)));
        if (node) node.scrollIntoView({ block: "start" });
      }
    })
    .catch(function (err) {
      $("#main").prepend(el(
        '<p class="empty-state">加载 <code>commands.json</code> 失败：' + esc(err.message) +
        "<br><small>本地预览请用 HTTP 服务起（<code>python3 -m http.server</code>），" +
        "直接双击打开 index.html 会被浏览器的同源策略挡住。</small></p>"
      ));
    });
})();
