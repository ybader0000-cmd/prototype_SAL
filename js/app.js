/* ============================================================
   SAL — Super Assisted Learning
   Application logic · prototype (no backend, everything local)
   ============================================================ */
(function () {
  "use strict";

  var DATA = window.SAL_DATA;
  var ICON_BASE = "#i-";

  var $ = function (sel, ctx) { return (ctx || document).querySelector(sel); };
  var $$ = function (sel, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(sel)); };

  function icon(name, cls) {
    return '<svg class="icon ' + (cls || "") + '" aria-hidden="true"><use href="' + ICON_BASE + name + '"></use></svg>';
  }

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  function normalize(value) {
    return String(value == null ? "" : value)
      .toLowerCase()
      .replace(/[\u064B-\u0652\u0670\u0640]/g, "")
      .replace(/[أإآٱ]/g, "ا")
      .replace(/ى/g, "ي")
      .replace(/ة/g, "ه")
      .replace(/\s+/g, " ")
      .trim();
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  var store = {
    get: function (key, fallback) {
      try {
        var raw = localStorage.getItem(key);
        return raw == null ? fallback : JSON.parse(raw);
      } catch (e) {
        return fallback;
      }
    },
    set: function (key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
    },
    remove: function (key) {
      try { localStorage.removeItem(key); } catch (e) {}
    }
  };

  var JU_EMAIL = /^[A-Za-z0-9._%+-]+@ju\.edu\.jo$/i;

  var state = {
    filter: "all",
    search: "",
    student: store.get("sal_student", null),
    premium: !!store.get("sal_premium", false),
    theme: document.documentElement.getAttribute("data-theme") || "light",
    currentCourse: null,
    activeTab: "summary",
    progress: store.get("sal_progress", {}),
    quiz: null,
    booking: null,
    player: null
  };

  if (!state.progress || typeof state.progress !== "object" || Array.isArray(state.progress)) {
    state.progress = {};
  }

  var SCENE_DURATION = 14;
  var SLOT_TIMES = ["16:00", "17:30", "19:00", "20:30"];
  var WEEKDAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
  var MONTHS = ["كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران", "تموز", "آب", "أيلول", "تشرين الأول", "تشرين الثاني", "كانون الأول"];

  var revealObserver = null;
  var initialRoute = true;

  /* ============================================================
     SMALL UTILITIES
     ============================================================ */
  function formatTime(seconds) {
    seconds = Math.max(0, Math.floor(seconds));
    var m = Math.floor(seconds / 60);
    var s = seconds % 60;
    return m + ":" + (s < 10 ? "0" : "") + s;
  }

  function formatTime12(value) {
    var parts = value.split(":");
    var h = parseInt(parts[0], 10);
    var m = parts[1];
    var suffix = h < 12 ? "ص" : "م";
    var hour = h % 12;
    if (hour === 0) hour = 12;
    return hour + ":" + m + " " + suffix;
  }

  function formatArabicDate(date) {
    return WEEKDAYS[date.getDay()] + " " + date.getDate() + " " + MONTHS[date.getMonth()];
  }

  function toLocalISO(date) {
    var y = date.getFullYear();
    var m = String(date.getMonth() + 1).padStart(2, "0");
    var d = String(date.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + d;
  }

  function initials(name) {
    var parts = String(name || "").trim().split(/\s+/);
    return parts[0] ? parts[0].charAt(0) : "ط";
  }

  function firstName(name) {
    return String(name || "").trim().split(/\s+/)[0] || "";
  }

  function shortText(text, max) {
    text = String(text || "");
    max = max || 82;
    return text.length > max ? text.slice(0, max - 1).trim() + "…" : text;
  }

  function toast(message, type) {
    var host = $("#toastHost");
    if (!host) return;
    type = type || "success";
    var node = document.createElement("div");
    node.className = "toast is-" + type;
    var ic = type === "error" ? "alert" : type === "info" ? "info" : "check-circle";
    node.innerHTML = '<span class="toast-icon">' + icon(ic) + "</span><span></span>";
    node.lastElementChild.textContent = message;
    host.appendChild(node);
    while (host.children.length > 3) host.removeChild(host.firstElementChild);
    setTimeout(function () {
      node.classList.add("is-leaving");
      setTimeout(function () {
        if (node.parentNode) node.parentNode.removeChild(node);
      }, 260);
    }, 4000);
  }

  function copyText(text) {
    function fallback() {
      var area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.focus();
      area.select();
      try { area.setSelectionRange(0, text.length); } catch (e) {}
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      document.body.removeChild(area);
      return ok;
    }
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(function () { return true; }).catch(function () { return fallback(); });
    }
    return Promise.resolve(fallback());
  }

  function downloadBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  /* ============================================================
     THEME
     ============================================================ */
  function applyTheme(theme, persist) {
    state.theme = theme === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", state.theme);
    if (persist) {
      try { localStorage.setItem("sal_theme", state.theme); } catch (e) {}
    }
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", state.theme === "dark" ? "#081512" : "#003f30");
    var toggle = $("#themeToggle");
    if (toggle) {
      toggle.setAttribute("aria-label", state.theme === "dark" ? "تفعيل المظهر النهاري" : "تفعيل المظهر الليلي");
      toggle.setAttribute("aria-pressed", state.theme === "dark" ? "true" : "false");
    }
  }

  /* ============================================================
     MODALS
     ============================================================ */
  var lastFocused = null;

  function openModal(modal) {
    if (!modal) return;
    $$(".modal.is-open").forEach(function (m) { if (m !== modal) closeModal(m, true); });
    lastFocused = document.activeElement;
    modal.classList.add("is-open");
    modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("modal-open");
    setTimeout(function () {
      var focusable = modal.querySelector("input:not([type=hidden]), button:not([disabled]), a[href]");
      if (focusable) focusable.focus();
    }, 80);
  }

  function closeModal(modal, skipRestore) {
    if (!modal) return;
    modal.classList.remove("is-open");
    modal.setAttribute("aria-hidden", "true");
    if (!$(".modal.is-open")) document.body.classList.remove("modal-open");
    if (!skipRestore && lastFocused && typeof lastFocused.focus === "function") {
      lastFocused.focus();
    }
  }

  function trapFocus(event) {
    if (event.key !== "Tab") return;
    var modal = $(".modal.is-open");
    if (!modal) return;
    var focusable = $$('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])', modal)
      .filter(function (el) { return el.offsetParent !== null; });
    if (!focusable.length) return;
    var first = focusable[0];
    var last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  /* ============================================================
     AUTH
     ============================================================ */
  function updateAuthUI() {
    var loginBtn = $("#loginBtn");
    if (!loginBtn) return;
    if (state.student) {
      loginBtn.className = "header-account";
      loginBtn.innerHTML = '<span class="avatar-mini">' + esc(initials(state.student.name)) + "</span><span>" + esc(firstName(state.student.name)) + "</span>";
      loginBtn.setAttribute("aria-label", "فتح حسابي");
    } else {
      loginBtn.className = "btn btn-ghost btn-sm";
      loginBtn.textContent = "تسجيل الدخول";
    }
    var plan = $("#accountPlan");
    if (plan) plan.textContent = state.premium ? "Pro تجريبي" : "مجاني";
  }

  function showAuthForm() {
    var form = $("#authFormView");
    var account = $("#authAccountView");
    if (form) form.hidden = false;
    if (account) account.hidden = true;
    var card = $("#authModal .modal-card");
    if (card) card.setAttribute("aria-labelledby", "authTitle");
  }

  function showAccount() {
    var form = $("#authFormView");
    var account = $("#authAccountView");
    if (!state.student) { showAuthForm(); return; }
    if (form) form.hidden = true;
    if (account) account.hidden = false;
    var h3 = account ? account.querySelector("h3") : null;
    if (h3) h3.id = "authAccountTitle";
    var card = $("#authModal .modal-card");
    if (card) card.setAttribute("aria-labelledby", "authAccountTitle");
    var name = $("#accountName");
    var email = $("#accountEmail");
    var id = $("#accountId");
    var initial = $("#accountInitial");
    var plan = $("#accountPlan");
    if (name) name.textContent = state.student.name;
    if (email) email.textContent = state.student.email;
    if (id) id.textContent = state.student.id;
    if (initial) initial.textContent = initials(state.student.name);
    if (plan) plan.textContent = state.premium ? "Pro تجريبي" : "مجاني";
  }

  function openAuth() {
    closeMobileMenu();
    if (state.student) showAccount(); else showAuthForm();
    openModal($("#authModal"));
  }

  function setFieldError(input, message) {
    if (!input) return;
    var field = input.closest(".field");
    if (!field) return;
    field.classList.toggle("has-error", !!message);
    var err = field.querySelector(".field-error");
    if (err) {
      if (message) err.textContent = message;
      err.classList.toggle("is-visible", !!message);
    }
    input.setAttribute("aria-invalid", message ? "true" : "false");
  }

  function clearAuthErrors() {
    ["authName", "authEmail", "authId"].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) setFieldError(el, "");
    });
  }

  function handleAuthSubmit(event) {
    event.preventDefault();
    var nameEl = $("#authName");
    var emailEl = $("#authEmail");
    var idEl = $("#authId");
    var terms = $("#authTerms");
    if (!nameEl || !emailEl || !idEl || !terms) return;

    var name = nameEl.value.trim();
    var email = emailEl.value.trim();
    var studentId = idEl.value.trim();
    var valid = true;

    if (name.length < 3) {
      setFieldError(nameEl, "أدخل اسمك الكامل (3 أحرف على الأقل).");
      valid = false;
    } else {
      setFieldError(nameEl, "");
    }

    if (!JU_EMAIL.test(email)) {
      setFieldError(emailEl, "يجب أن ينتهي البريد بـ @ju.edu.jo");
      valid = false;
    } else {
      setFieldError(emailEl, "");
    }

    if (!/^\d{7}$/.test(studentId)) {
      setFieldError(idEl, "الرقم الجامعي يتكوّن من 7 أرقام.");
      valid = false;
    } else {
      setFieldError(idEl, "");
    }

    if (!terms.checked) {
      toast("يرجى تأكيد أنك طالب مسجّل في الجامعة الأردنية.", "error");
      valid = false;
    }

    if (!valid) {
      var firstInvalid = $("#authForm .has-error input");
      if (firstInvalid) firstInvalid.focus();
      return;
    }

    state.student = { name: name, email: email, id: studentId };
    store.set("sal_student", state.student);
    updateAuthUI();
    showAccount();
    toast("تم التحقق بنجاح. أهلاً بك في SAL.", "success");
  }

  function handleLogout() {
    state.student = null;
    store.remove("sal_student");
    updateAuthUI();
    showAuthForm();
    closeModal($("#authModal"));
    toast("تم تسجيل الخروج.", "info");
  }

  /* ============================================================
     PREMIUM (demo)
     ============================================================ */
  function premiumLabel() {
    return state.premium ? "Pro تجريبي" : "مجاني";
  }

  function updatePremiumUI() {
    var activate = $("#premiumActivateBtn");
    if (activate) {
      activate.textContent = state.premium ? "إيقاف النسخة التجريبية" : "فعّل النسخة التجريبية من Pro";
      activate.className = state.premium ? "btn btn-outline btn-block" : "btn btn-primary btn-block";
    }
    var proBtn = $("#proPlanBtn");
    if (proBtn) {
      proBtn.textContent = state.premium ? "Pro مفعّل · إدارة التجربة" : "جرّب Pro لمادة واحدة";
    }
    var plan = $("#accountPlan");
    if (plan) plan.textContent = premiumLabel();
    updateSideProCard();
  }

  function togglePremium() {
    state.premium = !state.premium;
    store.set("sal_premium", state.premium);
    updatePremiumUI();
    if (state.currentCourse) {
      renderQuizContent(state.currentCourse);
      if (!state.premium) state.booking = null;
      renderBookingPanel(state.currentCourse);
    }
    closeModal($("#premiumModal"));
    toast(
      state.premium
        ? "تم تفعيل ميزات Pro التجريبية: بنك الأسئلة الكامل وحجز جلسات Teams."
        : "تم إيقاف النسخة التجريبية من Pro.",
      state.premium ? "success" : "info"
    );
  }

  function openPremium() {
    closeMobileMenu();
    updatePremiumUI();
    openModal($("#premiumModal"));
  }

  /* ============================================================
     REVEAL + COUNTERS
     ============================================================ */
  function observeReveals(root) {
    var scope = root || document;
    var items = $$(".reveal:not(.is-visible)", scope);
    if (!("IntersectionObserver" in window)) {
      items.forEach(function (el) { el.classList.add("is-visible"); });
      return;
    }
    if (!revealObserver) {
      revealObserver = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            revealObserver.unobserve(entry.target);
          }
        });
      }, { threshold: 0.1, rootMargin: "0px 0px -36px 0px" });
    }
    items.forEach(function (el) { revealObserver.observe(el); });
  }

  function initCounters() {
    var strip = $(".stats-strip");
    if (!strip) return;
    var counters = $$("[data-count]", strip);
    var started = false;

    function run() {
      if (started) return;
      started = true;
      counters.forEach(function (el) {
        var target = parseInt(el.getAttribute("data-count"), 10) || 0;
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
          el.textContent = String(target);
          return;
        }
        var start = performance.now();
        var duration = 1150;
        function frame(now) {
          var p = clamp((now - start) / duration, 0, 1);
          var eased = 1 - Math.pow(1 - p, 3);
          el.textContent = String(Math.round(target * eased));
          if (p < 1) requestAnimationFrame(frame);
                }
        requestAnimationFrame(frame);
      });
    }

    if (!("IntersectionObserver" in window)) { run(); return; }
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          run();
          observer.disconnect();
        }
      });
    }, { threshold: 0.35 });
    observer.observe(strip);
  }

  /* ============================================================
     LIBRARY
     ============================================================ */
  function courseMatches(course) {
    if (state.filter !== "all" && course.category !== state.filter) return false;
    var q = normalize(state.search);
    if (!q) return true;
    var hay = normalize([
      course.title,
      course.code,
      course.code.replace(/\s+/g, ""),
      course.description,
      course.categoryLabel,
      course.level,
      (course.tags || []).join(" "),
      (course.summary || []).map(function (s) { return s.title + " " + s.lead; }).join(" ")
    ].join(" "));
    return q.split(" ").every(function (word) { return hay.indexOf(word) !== -1; });
  }

  function progressPercent(course) {
    var read = getRead(course.id).length;
    return Math.round((read / course.summary.length) * 100);
  }

  function courseCard(course, index) {
    var pct = progressPercent(course);
    var progressHTML = pct > 0
      ? '<div class="course-progress"><div class="progress-track"><span style="width:' + pct + '%"></span></div><span>' + pct + "%</span></div>"
      : "";
    return (
      '<article class="course-card theme-' + esc(course.theme) + ' reveal" data-course-id="' + esc(course.id) + '" tabindex="0" role="link" aria-label="افتح مساق ' + esc(course.title) + '" style="--delay:' + Math.min(index * 0.045, 0.3) + 's">' +
        '<div class="course-card-top">' +
          '<span class="course-icon">' + icon(course.icon) + "</span>" +
          '<span class="pill pill-free">' + icon("check") + " مجاني</span>" +
        "</div>" +
        '<div class="course-code"><span>' + esc(course.code) + "</span><span class=\"dot\"></span><span>" + esc(course.categoryLabel) + "</span></div>" +
        "<h3>" + esc(course.title) + "</h3>" +
        '<p class="course-desc">' + esc(course.description) + "</p>" +
        '<div class="course-meta">' +
          "<span>" + icon("book") + " " + unitLabel(course.lessons) + "</span>" +
          "<span>" + icon("video") + " " + videoLabel(course.videos) + "</span>" +
          "<span>" + icon("clock") + " " + course.hours + " ساعات</span>" +
        "</div>" +
        progressHTML +
        '<div class="course-card-foot">' +
          '<span class="course-price">0 <small>د.أ</small></span>' +
          '<span class="course-open">استكشف المساق ' + icon("arrow") + "</span>" +
        "</div>" +
      "</article>"
    );
  }

  function renderCourses() {
    var grid = $("#courseGrid");
    if (!grid) return;
    var list = DATA.courses.filter(courseMatches);
    grid.innerHTML = list.map(courseCard).join("");

    var count = $("#libraryCount");
    if (count) {
      if (list.length === 1) {
        count.innerHTML = "عرض <strong>مساق واحد</strong> من أصل " + DATA.courses.length + " مساقات متاحة.";
      } else {
        count.innerHTML = "عرض <strong>" + list.length + "</strong> من أصل " + DATA.courses.length + " مساقات متاحة.";
      }
    }

    var empty = $("#libraryEmpty");
    if (empty) empty.hidden = list.length !== 0;
    observeReveals(grid);
  }

  function renderComingSoon() {
    var grid = $("#comingGrid");
    if (!grid) return;
    grid.innerHTML = DATA.comingSoon.map(function (item) {
      return (
        '<article class="course-card is-locked theme-' + esc(item.theme) + ' reveal">' +
          '<div class="course-card-top">' +
            '<span class="course-icon locked-icon">' + icon(item.icon) + "</span>" +
            '<span class="pill">' + icon("clock") + " قريباً</span>" +
          "</div>" +
          '<div class="course-code"><span>' + esc(item.college) + "</span></div>" +
          "<h3>" + esc(item.title) + "</h3>" +
          '<p class="course-desc">' + esc(item.desc) + "</p>" +
          '<div class="course-card-foot">' +
            '<span class="locked-note">' + icon("lock") + " ضمن خطة التوسع</span>" +
            '<button class="btn btn-soft btn-sm" type="button" data-notify="' + esc(item.title) + '">أبلغني</button>' +
          "</div>" +
        "</article>"
      );
    }).join("");
    observeReveals(grid);
  }

  function setFilter(filter) {
    state.filter = filter;
    $$("#libraryFilters button").forEach(function (btn) {
      btn.setAttribute("aria-pressed", btn.getAttribute("data-filter") === filter ? "true" : "false");
    });
    renderCourses();
  }

  function updateSearch(value) {
    state.search = value;
    var wrap = $("#librarySearchWrap");
    var input = $("#librarySearch");
    if (input && input.value !== value) input.value = value;
    if (wrap) wrap.classList.toggle("has-value", !!value);
    renderCourses();
  }

  function resetLibrary() {
    state.filter = "all";
    state.search = "";
    var input = $("#librarySearch");
    if (input) input.value = "";
    var wrap = $("#librarySearchWrap");
    if (wrap) wrap.classList.remove("has-value");
    $$("#libraryFilters button").forEach(function (btn) {
      btn.setAttribute("aria-pressed", btn.getAttribute("data-filter") === "all" ? "true" : "false");
    });
    renderCourses();
  }

  function navigateSection(id) {
    if (location.hash === "#" + id) {
      var el = document.getElementById(id);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      location.hash = "#" + id;
    }
  }

  /* ============================================================
     PROGRESS
     ============================================================ */
  function getRead(courseId) {
    var arr = state.progress[courseId];
    return Array.isArray(arr) ? arr : [];
  }

  function isRead(courseId, index) {
    return getRead(courseId).indexOf(index) !== -1;
  }

  function toggleRead(courseId, index) {
    var arr = getRead(courseId).slice();
    var at = arr.indexOf(index);
    if (at === -1) arr.push(index); else arr.splice(at, 1);
    state.progress[courseId] = arr;
    store.set("sal_progress", state.progress);
  }

  function updateProgressUI(course) {
    var read = getRead(course.id).length;
    var pct = Math.round((read / course.summary.length) * 100);
    var orb = $("#courseProgressOrb");
    var value = $("#courseProgressValue");
    var caption = $("#courseProgressCaption");
    var bar = $("#courseProgressBar");
    if (orb) orb.style.setProperty("--p", pct);
    if (value) value.textContent = pct + "%";
    if (caption) caption.innerHTML = "أكملت <strong>" + read + "</strong> من " + sectionsLabel(course.summary.length);
    if (bar) bar.style.width = pct + "%";
  }

  /* ============================================================
     COURSE RENDERING
     ============================================================ */
  function categoryLabel(course) {
    return course.categoryLabel || (course.category === "tourism" ? "الإدارة السياحية" : "مساق مشترك");
  }

  function unitLabel(count) {
    if (count === 1) return "وحدة واحدة";
    if (count === 2) return "وحدتان";
    return count + " وحدات";
  }

  function videoLabel(count) {
    if (count === 1) return "فيديو واحد";
    if (count === 2) return "فيديوهان";
    return count + " فيديوهات";
  }

  function sectionsLabel(count) {
    if (count === 1) return "قسم واحد";
    if (count === 2) return "قسمين";
    return count + " أقسام";
  }

  function summarySectionHTML(course, section, index) {
    var read = isRead(course.id, index);
    var open = index === 0;
    return (
      '<article class="sum-section' + (open ? " is-open" : "") + (read ? " is-read" : "") + '" data-sum-index="' + index + '">' +
        '<button class="sum-head" type="button" aria-expanded="' + (open ? "true" : "false") + '">' +
          '<span class="sum-num">0' + (index + 1) + "</span>" +
          '<span class="sum-head-text"><h3>' + esc(section.title) + "</h3><p>" + esc(section.lead) + "</p></span>" +
          '<svg class="icon sum-chevron" aria-hidden="true"><use href="#i-chevron-down"></use></svg>' +
        "</button>" +
        '<div class="sum-body">' +
          '<div class="sum-body-inner">' +
            '<div class="sum-body-content">' +
              '<ul class="sum-points">' +
                section.points.map(function (point) {
                  return "<li>" + icon("check") + "<span>" + esc(point) + "</span></li>";
                }).join("") +
              "</ul>" +
              '<div class="concept-box">' +
                icon("spark") +
                "<div><strong>مفهوم أساسي · " + esc(section.key.term) + "</strong><p>" + esc(section.key.text) + "</p></div>" +
              "</div>" +
              '<div class="sum-actions">' +
                '<button class="read-btn' + (read ? " is-read" : "") + '" type="button" data-read="' + index + '">' +
                  icon("check") + (read ? "تمت القراءة" : "علّم كمقروء") +
                "</button>" +
              "</div>" +
            "</div>" +
          "</div>" +
        "</div>" +
      "</article>"
    );
  }

  function summaryPanelHTML(course) {
    return (
      '<div class="panel-card">' +
        '<div class="panel-head">' +
          "<div>" +
            '<span class="panel-kicker">' + icon("sparkles") + " ملخص بصري مولّد ومراجع</span>" +
            "<h2>الملخص البصري</h2>" +
            "<p>" + (course.summary.length === 1 ? "قسم واحد مرتب من الفكرة إلى التطبيق. افتحه، اقرأ النقاط، وثبّت المفهوم الأساسي." : "أقسام مرتبة من الفكرة إلى التطبيق. افتح كل قسم، اقرأ النقاط، وثبّت المفهوم الأساسي.") + "</p>" +
          "</div>" +
          '<div class="panel-head-actions">' +
            '<button class="btn btn-outline btn-sm" type="button" id="printSummary">' + icon("download") + " طباعة / PDF</button>" +
          "</div>" +
        "</div>" +
        '<div class="summary-accordion" id="summaryAccordion">' +
          course.summary.map(function (section, index) { return summarySectionHTML(course, section, index); }).join("") +
        "</div>" +
        '<p class="summary-foot-note">' + icon("info") + " هذا الملخص مساعد تعليمي وليس بديلاً عن المحاضرة أو المادة الرسمية. المحتوى يُراجع بشرياً قبل النشر." + "</p>" +
      "</div>"
    );
  }

  function sideProInner(course) {
    if (state.premium) {
      return (
        '<span class="side-pro-icon">' + icon("sparkles") + "</span>" +
        "<h3>SAL Pro مفعّل</h3>" +
        '<p>بنك الأسئلة الكامل وجلسات Teams متاحة الآن في وضع التجربة. يمكنك إيقافها في أي وقت.</p>' +
        '<span class="pill pill-glass">' + icon("check") + " تجريبي</span>" +
        '<button class="btn btn-accent" type="button" data-open-premium>إدارة التجربة</button>'
      );
    }
    return (
      '<span class="side-pro-icon">' + icon("calendar") + "</span>" +
      "<h3>هل تحتاج شرحاً مباشراً؟</h3>" +
      "<p>احجز جلسة مع شارح حقيقي عبر Microsoft Teams، بعد أن تكمل الملخص والفيديو.</p>" +
      '<div class="side-price">4.99 <small>د.أ / لكل مادة</small></div>' +
      '<p class="side-term">ينتهي الاشتراك مع انتهاء الفصل الدراسي.</p>' +
      '<button class="btn btn-accent" type="button" data-open-pro>اشترك في هذه المادة</button>'
    );
  }

  function sidePanelHTML(course) {
    var read = getRead(course.id).length;
    var pct = Math.round((read / course.summary.length) * 100);
    return (
      '<aside class="course-side">' +
        '<div class="side-card">' +
          '<div class="side-card-head"><h3>تقدمك</h3><span class="pill ' + (state.premium ? "pill-pro" : "pill-soft") + '">' + premiumLabel() + "</span></div>" +
          '<div class="progress-orb" id="courseProgressOrb" style="--p:' + pct + '"><span id="courseProgressValue">' + pct + "%</span></div>" +
          '<p class="progress-caption" id="courseProgressCaption">أكملت <strong>' + read + "</strong> من " + sectionsLabel(course.summary.length) + "</p>" +
          '<div class="side-progress"><div class="progress-track"><span id="courseProgressBar" style="width:' + pct + '%"></span></div></div>' +
        "</div>" +
        '<div class="side-card">' +
          "<h3>ماذا ستتعلم؟</h3>" +
          '<p class="side-sub">' + esc(course.description) + "</p>" +
          '<ul class="side-checklist">' +
            course.summary.map(function (s) { return "<li>" + icon("check-circle") + "<span>" + esc(s.title) + "</span></li>"; }).join("") +
          "</ul>" +
        "</div>" +
        '<div class="side-card side-pro" id="sideProCard">' + sideProInner(course) + "</div>" +
        '<div class="side-card">' +
          "<h3>روابط سريعة</h3>" +
          '<div class="side-links">' +
            '<button class="side-link" type="button" data-goto-tab="video">' + icon("play") + " شاهد الفيديو الشارح</button>" +
            '<button class="side-link" type="button" data-goto-tab="quiz">' + icon("brain") + " اختبر فهمك</button>" +
            '<button class="side-link" type="button" data-goto-tab="booking">' + icon("calendar") + " احجز جلسة Teams</button>" +
            '<a class="side-link" href="mailto:sal.platform@ju.edu.jo">' + icon("mail") + " راسل فريق SAL</a>" +
          "</div>" +
        "</div>" +
      "</aside>"
    );
  }

  function courseTemplate(course) {
    return (
      '<article class="course-page theme-' + esc(course.theme) + '">' +
        '<div class="container">' +
          '<nav class="breadcrumb" aria-label="مسار التنقل">' +
            '<a href="#home">الرئيسية</a>' + icon("chevron-left") +
            '<a href="#library">مكتبة المساقات</a>' + icon("chevron-left") +
            "<span>" + esc(course.title) + "</span>" +
          "</nav>" +

          '<header class="course-hero">' +
            '<div class="course-hero-copy">' +
              '<div class="course-label-row">' +
                '<span class="pill pill-soft">' + icon("graduation") + " " + esc(course.categoryLabel) + "</span>" +
                '<span class="pill pill-free">' + icon("check") + " مجاني للأساسي</span>" +
                '<span class="pill">' + icon("shield") + " مراجعة بشرية</span>" +
              "</div>" +
              '<div class="course-code">' + esc(course.code) + " · " + esc(categoryLabel(course)) + "</div>" +
              "<h1>" + esc(course.title) + "</h1>" +
              '<p class="course-hero-desc">' + esc(course.description) + "</p>" +
              '<div class="course-hero-meta">' +
                "<span>" + icon("book") + " " + unitLabel(course.lessons) + "</span>" +
                "<span>" + icon("video") + " " + videoLabel(course.videos) + "</span>" +
                "<span>" + icon("clock") + " " + course.hours + " ساعات</span>" +
                "<span>" + icon("brain") + " " + course.quiz.length + " أسئلة استدلالية</span>" +
                "<span>" + icon("target") + " " + esc(course.level) + "</span>" +
              "</div>" +
              '<div class="course-hero-actions">' +
                '<button class="btn btn-primary" type="button" data-goto-tab="summary">' + icon("sparkles") + " ابدأ بالملخص</button>" +
                '<button class="btn btn-outline" type="button" data-goto-tab="video">' + icon("play") + " شاهد الفيديو</button>" +
              "</div>" +
            "</div>" +
            '<div class="course-art" aria-hidden="true">' +
              '<span class="course-art-ring"></span>' +
              '<span class="course-art-icon">' + icon(course.icon) + "</span>" +
              '<span class="course-art-chip">AI</span>' +
              '<span class="course-art-code">' + esc(course.code) + "</span>" +
            "</div>" +
          "</header>" +

          '<div class="course-tabs" role="tablist" aria-label="محتوى المساق">' +
            '<button class="tab-btn is-active" type="button" role="tab" aria-selected="true" tabindex="0" data-tab="summary">' + icon("book") + " الملخص البصري</button>" +
            '<button class="tab-btn" type="button" role="tab" aria-selected="false" tabindex="-1" data-tab="video">' + icon("video") + " الفيديو الشارح</button>" +
            '<button class="tab-btn" type="button" role="tab" aria-selected="false" tabindex="-1" data-tab="quiz">' + icon("brain") + " بنك الأسئلة <span class=\"tab-pro\">PRO</span></button>" +
            '<button class="tab-btn" type="button" role="tab" aria-selected="false" tabindex="-1" data-tab="booking">' + icon("calendar") + " جلسة مباشرة <span class=\"tab-pro\">PRO</span></button>" +
          "</div>" +

          '<div class="course-layout">' +
            '<div class="course-main">' +
              '<section class="tab-panel is-active" id="panel-summary" role="tabpanel" aria-label="الملخص البصري">' + summaryPanelHTML(course) + "</section>" +
              '<section class="tab-panel" id="panel-video" role="tabpanel" aria-label="الفيديو الشارح">' + videoPanelHTML(course) + "</section>" +
              '<section class="tab-panel" id="panel-quiz" role="tabpanel" aria-label="بنك الأسئلة">' + quizPanelHTML(course) + "</section>" +
              '<section class="tab-panel" id="panel-booking" role="tabpanel" aria-label="جلسة مباشرة">' + bookingPanelHTML() + "</section>" +
            "</div>" +
            sidePanelHTML(course) +
          "</div>" +
        "</div>" +
      "</article>"
    );
  }

  function initCourse(course, tab) {
    renderQuizContent(course);
    renderBookingPanel(course);
    if (!course.video) initPlayer(course);
    bindCourseTabsKeyboard();
    setTab(tab || "summary", { updateHash: false, scroll: false });
  }

  function openCourse(id, tab) {
    var course = DATA.courses.filter(function (c) { return c.id === id; })[0];
    if (!course) {
      toast("لم نجد هذا المساق ضمن المكتبة.", "error");
      closeCourse();
      navigateSection("library");
      return;
    }

    if (state.currentCourse && state.currentCourse.id === course.id) {
      if (tab && tab !== state.activeTab) setTab(tab, { updateHash: false });
      return;
    }

    stopPlayer();
    state.currentCourse = course;
    state.quiz = {
      courseId: course.id,
      index: 0,
      selected: null,
      checked: false,
      score: 0,
      done: false
    };
    state.booking = null;

    var view = $("#courseView");
    view.innerHTML = courseTemplate(course);
    view.hidden = false;
    $("#homeView").hidden = true;
    document.body.classList.add("is-course");
    window.scrollTo({ top: 0, behavior: "auto" });
    initCourse(course, tab);
    document.title = course.title + " | SAL — Super Assisted Learning";
    updateNavActive("library");
    closeMobileMenu();
    observeReveals(view);
  }

  function closeCourse() {
    stopPlayer();
    state.currentCourse = null;
    state.quiz = null;
    state.booking = null;
    state.activeTab = "summary";
    var view = $("#courseView");
    if (view) {
      view.hidden = true;
      view.innerHTML = "";
    }
    var home = $("#homeView");
    if (home) home.hidden = false;
    document.body.classList.remove("is-course");
    document.title = "SAL — Super Assisted Learning | تعلّم أسرع، افهم أعمق";
    renderCourses();
  }

  function setTab(tab, options) {
    options = options || {};
    var course = state.currentCourse;
    if (!course) return;
    var allowed = ["summary", "video", "quiz", "booking"];
    if (allowed.indexOf(tab) === -1) tab = "summary";
    if (state.activeTab === "video" && tab !== "video") pausePlayer();

    state.activeTab = tab;
    $$(".course-tabs .tab-btn").forEach(function (btn) {
      var active = btn.getAttribute("data-tab") === tab;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
      btn.tabIndex = active ? 0 : -1;
    });
    $$(".course-main .tab-panel").forEach(function (panel) {
      panel.classList.toggle("is-active", panel.id === "panel-" + tab);
    });

    if (tab === "quiz") renderQuizContent(course);
    if (tab === "booking") {
      var bk = state.booking;
      if (!bk || bk.courseId !== course.id || bk.premiumAtRender !== state.premium) {
        renderBookingPanel(course);
      }
    }

    if (options.updateHash) {
      var hash = "#course/" + course.id + "/" + tab;
      if (location.hash !== hash) history.replaceState(null, "", hash);
    }
    if (options.scroll) {
      var tabs = $(".course-tabs");
      if (tabs) {
        setTimeout(function () {
          tabs.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 30);
      }
    }
  }

  function bindCourseTabsKeyboard() {
    var tabs = $(".course-tabs");
    if (!tabs) return;
    tabs.addEventListener("keydown", function (event) {
      if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
      var buttons = $$(".tab-btn", tabs);
      var index = buttons.indexOf(document.activeElement);
      if (index === -1) return;
      event.preventDefault();
      var next = event.key === "ArrowRight" ? index - 1 : index + 1;
      if (next < 0) next = buttons.length - 1;
      if (next >= buttons.length) next = 0;
      buttons[next].focus();
      setTab(buttons[next].getAttribute("data-tab"), { updateHash: true });
    });
  }

  /* ============================================================
     ROUTING
     ============================================================ */
  function updateNavActive(id) {
    $$(".desktop-nav .nav-link").forEach(function (link) {
      link.classList.toggle("is-active", link.getAttribute("data-nav") === id);
    });
  }

  function route() {
    var raw = location.hash.replace(/^#/, "");
    try { raw = decodeURIComponent(raw); } catch (e) {}

    if (raw.indexOf("course/") === 0) {
      var parts = raw.split("/");
      openCourse(parts[1], parts[2]);
      initialRoute = false;
      return;
    }

    if (!$("#courseView").hidden) closeCourse();

    if (!raw || raw === "home") {
      if (initialRoute) window.scrollTo(0, 0);
      updateNavActive("home");
    } else {
      var el = document.getElementById(raw);
      if (el) {
        requestAnimationFrame(function () {
          el.scrollIntoView({ behavior: initialRoute ? "auto" : "smooth", block: "start" });
        });
      }
      updateNavActive(raw);
    }
    initialRoute = false;
  }

  /* ============================================================
     VIDEO PLAYER
     ============================================================ */
  function buildScenes(course) {
    var s = course.summary || [];
    var scenes = [];

    scenes.push({
      kicker: "المشهد الأول · إطار سريع",
      title: course.title + " في ثلاث دقائق",
      text: course.description,
      chips: [course.code, course.categoryLabel, unitLabel(course.lessons)],
      cards: s.map(function (section) { return section.title; }).slice(0, 3),
      caption: "في هذا الفيديو نعيد تقديم مادتك عبر " + (s.length + 2) + " مشاهد: الفكرة الأساسية، ثم الملخص، ثم الخلاصة."
    });

    s.forEach(function (section, index) {
      scenes.push({
        kicker: "المحطة " + (index + 1) + " · ملخص بصري",
        title: section.title,
        text: section.lead,
        chips: [course.code, "ملخص بصري"],
        cards: section.points.map(function (point) { return shortText(point, 88); }),
        caption: section.lead + " " + section.points[0]
      });
    });

    scenes.push({
      kicker: "المشهد الأخير · الخلاصة",
      title: "ماذا تخرج به",
      text: "راجع المفاهيم الأساسية، ثم اختبر فهمك في بنك الأسئلة.",
      chips: ["خلاصة", "مراجعة", "اختبار فهم"],
      cards: s.map(function (section) { return section.key.term + ": " + shortText(section.key.text, 66); }),
      caption: "تذكّر: " + s.map(function (section) { return section.key.term; }).join("، ") + ". حان وقت اختبار الفهم."
    });

    return scenes;
  }

  function courseVideoPanelHTML(course) {
    var v = course.video;
    return (
      '<div class="panel-card">' +
        '<div class="panel-head">' +
          "<div>" +
            '<span class="panel-kicker">' + icon("video") + " فيديو المساق</span>" +
            "<h2>" + esc(v.title) + "</h2>" +
            "<p>" + esc(v.note) + "</p>" +
          "</div>" +
          '<div class="panel-head-actions"><span class="pill pill-soft">' + icon("video") + " فيديو واحد · " + formatTime(v.duration) + "</span></div>" +
        "</div>" +
        '<div class="video-layout">' +
          '<div class="course-video" id="courseVideoWrap">' +
            '<video id="courseVideo" controls preload="metadata" playsinline controlslist="nodownload">' +
              '<source src="' + esc(v.src) + '" type="video/mp4">' +
              "متصفحك لا يدعم تشغيل ملفات الفيديو." +
            "</video>" +
          "</div>" +
          '<div class="video-side">' +
            '<div class="video-side-card">' +
              "<h3>عن هذا الفيديو <span>" + esc(v.badge) + "</span></h3>" +
              "<p>يمكنك التحكم بالتشغيل والتقديم والصوت وملء الشاشة من شريط التحكم داخل المشغّل. الفيديو يعمل محلياً دون اتصال بالإنترنت.</p>" +
              '<div class="video-hint">' + icon("info") + " شاهد الفيديو كاملاً، ثم راجع الملخص البصري واختبر فهمك." + "</div>" +
            "</div>" +
            '<div class="video-side-card">' +
              "<h3>ماذا بعد الفيديو؟ <span>مسارك</span></h3>" +
              '<div class="side-links">' +
                '<button class="side-link" type="button" data-goto-tab="quiz">' + icon("brain") + " اختبر فهمك بالأسئلة</button>" +
                '<button class="side-link" type="button" data-goto-tab="summary">' + icon("book") + " راجع الملخص البصري</button>" +
                '<button class="side-link" type="button" data-goto-tab="booking">' + icon("calendar") + " احجز جلسة Teams</button>" +
              "</div>" +
            "</div>" +
          "</div>" +
        "</div>" +
      "</div>"
    );
  }

  function videoPanelHTML(course) {
    if (course.video) return courseVideoPanelHTML(course);
    var scenes = buildScenes(course);
    return (
      '<div class="panel-card">' +
        '<div class="panel-head">' +
          "<div>" +
            '<span class="panel-kicker">' + icon("sparkles") + " SAL AI Studio</span>" +
            "<h2>الفيديو الشارح</h2>" +
            "<p>فيديو تعليمي مولّد بالذكاء الاصطناعي، مع نص مرافق وتحكم بالسرعة ومحطات قابلة للتنقل. لا تشغيل تلقائي.</p>" +
          "</div>" +
          '<div class="panel-head-actions"><span class="pill pill-soft">' + icon("video") + " " + scenes.length + " مشاهد · " + formatTime(scenes.length * SCENE_DURATION) + "</span></div>" +
        "</div>" +

        '<div class="video-layout">' +
          '<div class="sal-player" id="salPlayer" tabindex="0" aria-label="مشغل فيديو تعليمي تفاعلي">' +
            '<div class="player-stage" id="playerStage">' +
              '<div class="stage-top">' +
                '<span class="stage-brand"><span class="dot"></span> SAL AI Studio</span>' +
                '<span class="stage-ai">' + icon("spark") + " مولّد بالذكاء الاصطناعي</span>" +
              "</div>" +
              '<div class="stage-watermark">' + esc(course.code) + "</div>" +
              '<div class="stage-content" id="stageContent"></div>' +
              '<div class="stage-caption" id="stageCaption"><p></p></div>' +
              '<div class="player-overlay" id="playerOverlay">' +
                '<button class="big-play" type="button" id="bigPlay" aria-label="تشغيل الفيديو">' + icon("play") + "</button>" +
              "</div>" +
            "</div>" +
            '<div class="player-controls">' +
              '<button class="pc-btn" type="button" id="playBtn" aria-label="تشغيل / إيقاف">' + icon("play") + "</button>" +
              '<span class="time-label" id="timeNow">0:00</span>' +
              '<div class="timeline" id="timeline" role="slider" tabindex="0" aria-label="موضع الفيديو" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">' +
                '<div class="timeline-track"><div class="timeline-fill" id="timelineFill"></div></div>' +
              "</div>" +
              '<span class="time-label" id="timeTotal">' + formatTime(scenes.length * SCENE_DURATION) + "</span>" +
              '<button class="pc-btn" type="button" id="speedBtn" aria-label="سرعة التشغيل">1×</button>' +
              '<button class="pc-btn is-on" type="button" id="ccBtn" aria-label="النص المرافق" aria-pressed="true">CC</button>' +
              '<button class="pc-btn" type="button" id="soundBtn" aria-label="التعليق الصوتي" aria-pressed="false">' + icon("volume-off") + "</button>" +
              '<button class="pc-btn" type="button" id="fsBtn" aria-label="ملء الشاشة">' + icon("expand") + "</button>" +
            "</div>" +
          "</div>" +

          '<div class="video-side">' +
            '<div class="video-side-card">' +
              "<h3>محطات الفيديو <span>" + scenes.length + " مشاهد</span></h3>" +
              '<div class="chapter-list" id="chapterList">' +
                scenes.map(function (scene, index) {
                  return '<button class="chapter-btn" type="button" data-chapter="' + index + '">' +
                    '<span class="chapter-num">0' + (index + 1) + "</span>" +
                    '<span class="chapter-info"><strong>' + esc(scene.title) + "</strong><small>" + esc(scene.kicker) + "</small></span>" +
                  "</button>";
                }).join("") +
              "</div>" +
              '<div class="video-hint">' + icon("info") + " يمكنك التنقل بين المشاهد، تغيير السرعة، أو قراءة النص الكامل أسفل المشغل." + "</div>" +
            "</div>" +
            '<div class="video-side-card">' +
              "<h3>ماذا بعد الفيديو؟ <span>مسارك</span></h3>" +
              '<div class="side-links">' +
                '<button class="side-link" type="button" data-goto-tab="quiz">' + icon("brain") + " اختبر فهمك بالأسئلة</button>" +
                '<button class="side-link" type="button" data-goto-tab="summary">' + icon("book") + " راجع الملخص البصري</button>" +
                '<button class="side-link" type="button" data-goto-tab="booking">' + icon("calendar") + " احجز جلسة Teams</button>" +
              "</div>" +
            "</div>" +
          "</div>" +
        "</div>" +

        '<details class="transcript-details">' +
          "<summary>النص الكامل للفيديو " + icon("chevron-down") + "</summary>" +
          '<div class="transcript-list" id="transcriptList">' +
            scenes.map(function (scene, index) {
              return '<div class="transcript-line" data-transcript="' + index + '"><span>0' + (index + 1) + "</span><p>" + esc(scene.caption) + "</p></div>";
            }).join("") +
          "</div>" +
        "</details>" +
      "</div>"
    );
  }

  function stopPlayer() {
    if (state.player) {
      pausePlayer();
      state.player = null;
    }
    if ("speechSynthesis" in window) {
      try { window.speechSynthesis.cancel(); } catch (e) {}
    }
  }

  function initPlayer(course) {
    var p = {
      course: course,
      scenes: buildScenes(course),
      time: 0,
      total: buildScenes(course).length * SCENE_DURATION,
      playing: false,
      speed: 1,
      scene: -1,
      sound: false,
      captions: true,
      raf: null,
      last: 0,
      els: {}
    };
    p.els.stage = $("#playerStage");
    p.els.content = $("#stageContent");
    p.els.caption = $("#stageCaption");
    p.els.captionText = p.els.caption ? p.els.caption.querySelector("p") : null;
    p.els.overlay = $("#playerOverlay");
    p.els.bigPlay = $("#bigPlay");
    p.els.playBtn = $("#playBtn");
    p.els.timeNow = $("#timeNow");
    p.els.timeTotal = $("#timeTotal");
    p.els.timeline = $("#timeline");
    p.els.fill = $("#timelineFill");
    p.els.speedBtn = $("#speedBtn");
    p.els.ccBtn = $("#ccBtn");
    p.els.soundBtn = $("#soundBtn");
    p.els.fsBtn = $("#fsBtn");
    p.els.chapters = $$("#chapterList .chapter-btn");
    p.els.transcript = $$("#transcriptList .transcript-line");

    state.player = p;
    renderScene(p, 0, true);
    updatePlayerUI(p);

    if (!p.els.playBtn) return;

    p.els.playBtn.addEventListener("click", function () { togglePlay(p); });
    if (p.els.bigPlay) p.els.bigPlay.addEventListener("click", function () { togglePlay(p); });
    p.els.timeline.addEventListener("pointerdown", function (event) {
      p.els.timeline.setPointerCapture && p.els.timeline.setPointerCapture(event.pointerId);
      p.dragging = true;
      seekFromPointer(p, event);
    });
    p.els.timeline.addEventListener("pointermove", function (event) {
      if (p.dragging) seekFromPointer(p, event);
    });
    p.els.timeline.addEventListener("pointerup", function () { p.dragging = false; });
    p.els.timeline.addEventListener("pointercancel", function () { p.dragging = false; });
    p.els.timeline.addEventListener("keydown", function (event) {
      if (event.key === "ArrowLeft") { event.preventDefault(); seekTo(p, p.time + 5); }
      else if (event.key === "ArrowRight") { event.preventDefault(); seekTo(p, p.time - 5); }
      else if (event.key === "Home") { event.preventDefault(); seekTo(p, 0); }
      else if (event.key === "End") { event.preventDefault(); seekTo(p, p.total); }
    });
    p.els.speedBtn.addEventListener("click", function () {
      var speeds = [1, 1.25, 1.5, 0.75];
      var at = speeds.indexOf(p.speed);
      p.speed = speeds[(at + 1) % speeds.length];
      p.els.speedBtn.textContent = p.speed + "×";
      p.els.speedBtn.setAttribute("aria-label", "سرعة التشغيل " + p.speed + "×");
    });
    p.els.ccBtn.addEventListener("click", function () {
      p.captions = !p.captions;
      p.els.caption.classList.toggle("is-hidden", !p.captions);
      p.els.ccBtn.classList.toggle("is-on", p.captions);
      p.els.ccBtn.setAttribute("aria-pressed", p.captions ? "true" : "false");
    });
    p.els.soundBtn.addEventListener("click", function () { toggleSound(p); });
    p.els.fsBtn.addEventListener("click", function () { toggleFullscreen(p); });
    p.els.chapters.forEach(function (btn) {
      btn.addEventListener("click", function () {
        var index = parseInt(btn.getAttribute("data-chapter"), 10);
        seekTo(p, index * SCENE_DURATION + 0.01);
        if (!p.playing) play(p);
      });
    });
    var playerRoot = $("#salPlayer");
    if (playerRoot) {
      playerRoot.addEventListener("keydown", function (event) {
        if (event.key === " " || event.key === "k") {
          if (event.target === playerRoot || event.target === p.els.timeline) {
            event.preventDefault();
            togglePlay(p);
          }
        }
      });
    }
  }

  function renderScene(p, index, force) {
    if (!p || !p.els.content) return;
    index = clamp(index, 0, p.scenes.length - 1);
    if (!force && p.scene === index) return;
    p.scene = index;
    var scene = p.scenes[index];
    p.els.content.innerHTML =
      '<div class="scene-copy">' +
        '<span class="scene-kicker">' + icon("spark") + " " + esc(scene.kicker) + "</span>" +
        '<h3 class="scene-title">' + esc(scene.title) + "</h3>" +
        '<p class="scene-text">' + esc(scene.text) + "</p>" +
        '<div class="scene-chips">' + scene.chips.map(function (c) { return "<span>" + esc(c) + "</span>"; }).join("") + "</div>" +
      "</div>" +
      '<div class="scene-visual">' +
        scene.cards.map(function (card, i) {
          return '<div class="scene-card"><span class="sc-num">0' + (i + 1) + "</span><p>" + esc(card) + "</p></div>";
        }).join("") +
      "</div>";

    if (p.els.captionText) p.els.captionText.textContent = scene.caption;

    p.els.chapters.forEach(function (btn, i) {
      btn.classList.toggle("is-active", i === index);
      btn.classList.toggle("is-done", i < index);
    });
    p.els.transcript.forEach(function (line, i) {
      line.classList.toggle("is-active", i === index);
    });

    if (p.playing && p.sound) speak(scene.caption);
  }

  function updatePlayerUI(p) {
    if (!p || !p.els.playBtn) return;
    var ratio = p.total ? clamp(p.time / p.total, 0, 1) : 0;
    if (p.els.fill) p.els.fill.style.width = (ratio * 100) + "%";
    if (p.els.timeNow) p.els.timeNow.textContent = formatTime(p.time);
    if (p.els.timeTotal) p.els.timeTotal.textContent = formatTime(p.total);
    p.els.playBtn.innerHTML = icon(p.playing ? "pause" : "play");
    if (p.els.overlay) p.els.overlay.classList.toggle("is-hidden", p.playing);
    if (p.els.bigPlay) {
      var ended = p.time >= p.total - 0.05;
      p.els.bigPlay.innerHTML = icon(ended ? "replay" : "play");
      p.els.bigPlay.setAttribute("aria-label", ended ? "إعادة تشغيل الفيديو" : "تشغيل الفيديو");
    }
    if (p.els.timeline) p.els.timeline.setAttribute("aria-valuenow", String(Math.round(ratio * 100)));
  }

  function play(p) {
    if (!p) return;
    if (p.time >= p.total - 0.05) {
      p.time = 0;
      renderScene(p, 0, true);
    }
    p.playing = true;
    p.last = performance.now();
    updatePlayerUI(p);
    cancelAnimationFrame(p.raf);
    p.raf = requestAnimationFrame(function tick(now) {
      if (!p.playing) return;
      var dt = Math.min((now - p.last) / 1000, 0.35) * p.speed;
      p.last = now;
      p.time = Math.min(p.time + dt, p.total);
      var index = Math.min(Math.floor(p.time / SCENE_DURATION), p.scenes.length - 1);
      if (index !== p.scene) renderScene(p, index);
      updatePlayerUI(p);
      if (p.time >= p.total) {
        p.playing = false;
        updatePlayerUI(p);
        return;
      }
      p.raf = requestAnimationFrame(tick);
    });
    if (p.sound) speak(p.scenes[p.scene] ? p.scenes[p.scene].caption : "");
  }

  function pause(p) {
    if (!p) return;
    p.playing = false;
    cancelAnimationFrame(p.raf);
    updatePlayerUI(p);
    if ("speechSynthesis" in window) {
      try { window.speechSynthesis.cancel(); } catch (e) {}
    }
  }

  function pausePlayer() {
    if (state.player) pause(state.player);
  }

  function togglePlay(p) {
    if (!p) return;
    if (p.playing) pause(p); else play(p);
  }

  function seekTo(p, seconds) {
    if (!p) return;
    p.time = clamp(seconds, 0, p.total);
    var index = Math.min(Math.floor(p.time / SCENE_DURATION), p.scenes.length - 1);
    renderScene(p, index);
    updatePlayerUI(p);
    if (p.playing && p.sound) speak(p.scenes[index].caption);
  }

  function seekFromPointer(p, event) {
    var rect = p.els.timeline.getBoundingClientRect();
    var ratio = clamp((rect.right - event.clientX) / rect.width, 0, 1);
    seekTo(p, ratio * p.total);
  }

  function speak(text) {
    if (!("speechSynthesis" in window) || !text) return;
    try {
      window.speechSynthesis.cancel();
      var utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "ar-JO";
      utterance.rate = 0.95;
      utterance.pitch = 1;
      var voices = window.speechSynthesis.getVoices() || [];
      var arabic = voices.filter(function (v) { return /^ar/i.test(v.lang); })[0];
      if (arabic) utterance.voice = arabic;
      window.speechSynthesis.speak(utterance);
    } catch (e) {}
  }

  function toggleSound(p) {
    if (!("speechSynthesis" in window)) {
      toast("التعليق الصوتي غير مدعوم في هذا المتصفح.", "error");
      return;
    }
    p.sound = !p.sound;
    p.els.soundBtn.classList.toggle("is-on", p.sound);
    p.els.soundBtn.setAttribute("aria-pressed", p.sound ? "true" : "false");
    p.els.soundBtn.innerHTML = icon(p.sound ? "volume" : "volume-off");
    if (p.sound) {
      toast("تم تشغيل التعليق الصوتي. قد يعتمد الصوت على الأصوات العربية المتاحة في جهازك.", "info");
      if (p.playing) speak(p.scenes[p.scene].caption);
    } else {
      try { window.speechSynthesis.cancel(); } catch (e) {}
    }
  }

  function toggleFullscreen(p) {
    var stage = p.els.stage;
    if (!stage) return;
    if (!document.fullscreenElement) {
      if (stage.requestFullscreen) {
        stage.requestFullscreen().catch(function () { toast("تعذر تشغيل ملء الشاشة.", "error"); });
      } else {
        toast("ملء الشاشة غير مدعوم في هذا المتصفح.", "info");
      }
    } else if (document.exitFullscreen) {
      document.exitFullscreen();
    }
  }

  /* ============================================================
     QUIZ
     ============================================================ */
  function quizPanelHTML(course) {
    return (
      '<div class="panel-card">' +
        '<div class="quiz-head">' +
          "<div>" +
            '<span class="panel-kicker">' + icon("brain") + " بنك أسئلة استدلالي</span>" +
            "<h2>اختبر فهمك — لا حفظك.</h2>" +
            "<p>كل سؤال يقيس مهارة مختلفة ويشرح سبب الإجابة. السؤال الأول متاح مجاناً، وباقي البنك ضمن Pro.</p>" +
          "</div>" +
          '<span class="pill pill-pro">' + icon("sparkles") + " Pro</span>" +
        "</div>" +
        '<div class="quiz-progress-row">' +
          '<div class="quiz-progress-bar"><span id="quizProgressFill"></span></div>' +
          '<span class="quiz-counter" id="quizCounter">1 / ' + course.quiz.length + "</span>" +
        "</div>" +
        '<div id="quizContent"></div>' +
      "</div>"
    );
  }

  function renderQuizContent(course) {
    var box = $("#quizContent");
    if (!box || !course) return;
    var q = state.quiz;
    if (!q || q.courseId !== course.id) return;

    var total = course.quiz.length;
    var progress = q.done ? 100 : ((q.index + (q.checked ? 1 : 0)) / total) * 100;
    var fill = $("#quizProgressFill");
    var counter = $("#quizCounter");
    if (fill) fill.style.width = clamp(progress, 0, 100) + "%";
    if (counter) counter.textContent = q.done ? "اكتمل" : (q.index + 1) + " / " + total;

    if (q.done) {
      box.innerHTML = quizResultHTML(course);
      return;
    }

    if (!state.premium && q.index > 0) {
      box.innerHTML =
        '<div class="feature-gate">' +
          '<span class="gate-icon">' + icon("lock") + "</span>" +
          '<span class="pill pill-pro">Pro</span>' +
          "<h3>أكمل بنك الأسئلة مع SAL Pro</h3>" +
          "<p>أجبت على السؤال المجاني. لمواصلة قياس فهمك والوصول إلى تفسير كل إجابة، فعّل النسخة التجريبية من Pro.</p>" +
          '<div class="gate-features">' +
            "<span>" + icon("brain") + " أسئلة استدلالية كاملة</span>" +
            "<span>" + icon("check-circle") + " تفسير سبب كل إجابة</span>" +
            "<span>" + icon("calendar") + " جلسات Teams</span>" +
          "</div>" +
          '<div class="gate-actions">' +
            '<button class="btn btn-primary" type="button" data-open-premium>فعّل التجربة الآن</button>' +
            '<a class="btn btn-outline" href="#pricing">عرض الخطط</a>' +
          "</div>" +
        "</div>";
      return;
    }

    var question = course.quiz[q.index];
    var letters = ["أ", "ب", "ج", "د"];
    var optionsHTML = question.options.map(function (option, index) {
      var cls = "option";
      var optIcon = "";
      if (q.checked) {
        if (index === question.answer) {
          cls += " is-correct";
          optIcon = icon("check", "option-icon");
        } else if (index === q.selected) {
          cls += " is-wrong";
          optIcon = icon("close", "option-icon");
        }
      } else if (index === q.selected) {
        cls += " is-selected";
      }
      return '<button class="' + cls + '" type="button" role="radio" aria-checked="' + (index === q.selected ? "true" : "false") + '" data-quiz-option="' + index + '"' + (q.checked ? " disabled" : "") + ">" +
        '<span class="option-letter">' + letters[index] + "</span>" +
        '<span class="option-text">' + esc(option) + "</span>" +
        optIcon +
      "</button>";
    }).join("");

    var reasonHTML = "";
    if (q.checked) {
      var correct = q.selected === question.answer;
      reasonHTML =
        '<div class="reason-box is-visible ' + (correct ? "is-correct" : "") + '">' +
          '<span class="reason-icon">' + icon(correct ? "check-circle" : "info") + "</span>" +
          "<div>" +
            "<strong>" + (correct ? "إجابة صحيحة — أحسنت" : "ليست الإجابة الصحيحة") + "</strong>" +
            "<p>" + esc(question.why) + "</p>" +
            '<p style="margin-top:6px;color:var(--ink-soft);font-weight:600">الإجابة الصحيحة: ' + esc(question.options[question.answer]) + "</p>" +
          "</div>" +
        "</div>";
    }

    var actionHTML;
    if (q.checked) {
      var last = q.index === total - 1;
      actionHTML = '<button class="btn btn-primary" type="button" data-quiz-next>' + (last ? "عرض النتيجة" : "السؤال التالي") + " " + icon("arrow") + "</button>";
    } else {
      actionHTML = '<button class="btn btn-primary" type="button" data-quiz-check' + (q.selected == null ? " disabled" : "") + ">" + icon("check") + " تأكد من الإجابة</button>";
    }

    box.innerHTML =
      '<div class="question-card">' +
        '<div class="q-meta">' +
          '<span class="q-skill">' + icon("brain") + " استدلال وتطبيق</span>" +
          '<span class="q-free">' + (q.index === 0 && !state.premium ? "السؤال المجاني · " : "") + "السؤال " + (q.index + 1) + " من " + total + "</span>" +
        "</div>" +
        '<p class="q-text">' + esc(question.q) + "</p>" +
        '<div class="quiz-options" role="radiogroup" aria-label="خيارات الإجابة">' + optionsHTML + "</div>" +
        reasonHTML +
        '<div class="quiz-actions">' +
          '<span class="quiz-note">اختر إجابة واحدة ثم اضغط «تأكد من الإجابة».</span>' +
          actionHTML +
        "</div>" +
      "</div>";
  }

  function quizResultHTML(course) {
    var q = state.quiz;
    var total = course.quiz.length;
    var pct = Math.round((q.score / total) * 100);
    var message;
    if (pct === 100) {
      message = "إتقان ممتاز. تستطيع الانتقال إلى مساق آخر أو حجز جلسة لتعميق الفهم.";
    } else if (pct >= 67) {
      message = "فهم جيد. راجع الأقسام التي أخطأت فيها ثم أعد المحاولة، أو احجز جلسة قصيرة مع شارح.";
    } else {
      message = "تحتاج مراجعة. ابدأ بالملخص البصري والفيديو، ثم أعد الاختبار. لا بأس، الفهم رحلة.";
    }
    return (
      '<div class="quiz-result">' +
        '<div class="score-ring" style="--p:' + pct + '">' +
          '<div class="score-ring-inner"><strong>' + pct + "%</strong><span>نتيجة الفهم</span></div>" +
        "</div>" +
        "<h3>" + (pct === 100 ? "إتقان ممتاز" : pct >= 67 ? "فهم جيد" : "تحتاج مراجعة") + "</h3>" +
        "<p>" + message + "</p>" +
        '<div class="result-stats">' +
          '<div class="result-stat"><strong>' + q.score + "</strong><span>إجابات صحيحة</span></div>" +
          '<div class="result-stat"><strong>' + (total - q.score) + "</strong><span>تحتاج مراجعة</span></div>" +
          '<div class="result-stat"><strong>' + total + "</strong><span>إجمالي الأسئلة</span></div>" +
        "</div>" +
        '<div class="result-actions">' +
          '<button class="btn btn-primary" type="button" data-quiz-retry>' + icon("refresh") + " أعد المحاولة</button>" +
          '<button class="btn btn-outline" type="button" data-goto-tab="summary">' + icon("book") + " راجع الملخص</button>" +
          '<button class="btn btn-soft" type="button" data-goto-tab="booking">' + icon("calendar") + " احجز جلسة شرح</button>" +
        "</div>" +
      "</div>"
    );
  }

  function handleQuizClick(target) {
    var q = state.quiz;
    var course = state.currentCourse;
    if (!q || !course) return false;

    var option = target.closest("[data-quiz-option]");
    if (option) {
      if (q.checked) return true;
      q.selected = parseInt(option.getAttribute("data-quiz-option"), 10);
      $$("#quizContent .option").forEach(function (el, index) {
        el.classList.toggle("is-selected", index === q.selected);
        el.setAttribute("aria-checked", index === q.selected ? "true" : "false");
      });
      var check = $("#quizContent [data-quiz-check]");
      if (check) check.disabled = false;
      return true;
    }

    if (target.closest("[data-quiz-check]")) {
      if (q.checked || q.selected == null) return true;
      if (q.selected === course.quiz[q.index].answer) q.score += 1;
      q.checked = true;
      renderQuizContent(course);
      return true;
    }

    if (target.closest("[data-quiz-next]")) {
      if (!q.checked) return true;
      if (q.index < course.quiz.length - 1) {
        q.index += 1;
        q.selected = null;
        q.checked = false;
      } else {
        q.done = true;
      }
      renderQuizContent(course);
      return true;
    }

    if (target.closest("[data-quiz-retry]")) {
      state.quiz = { courseId: course.id, index: 0, selected: null, checked: false, score: 0, done: false };
      renderQuizContent(course);
      return true;
    }

    return false;
  }

  /* ============================================================
     BOOKING
     ============================================================ */
  function bookingPanelHTML() {
    return '<div class="panel-card" id="bookingPanel"></div>';
  }

  function buildDays() {
    var days = [];
    var cursor = new Date();
    cursor.setHours(0, 0, 0, 0);
    cursor.setDate(cursor.getDate() + 1);
    var guard = 0;
    while (days.length < 5 && guard < 30) {
      guard += 1;
      var dow = cursor.getDay();
      if (dow !== 5 && dow !== 6) days.push(new Date(cursor));
      cursor.setDate(cursor.getDate() + 1);
    }
    return days;
  }

  function slotAvailable(dayIndex, slotIndex) {
    return (dayIndex * SLOT_TIMES.length + slotIndex) % 6 !== 5;
  }

  function firstAvailableTime(dayIndex) {
    for (var i = 0; i < SLOT_TIMES.length; i += 1) {
      if (slotAvailable(dayIndex, i)) return SLOT_TIMES[i];
    }
    return SLOT_TIMES[0];
  }

  function ensureBooking(course) {
    if (!state.booking || state.booking.courseId !== course.id) {
      var days = buildDays();
      state.booking = {
        courseId: course.id,
        days: days,
        dayIndex: 0,
        time: firstAvailableTime(0),
        done: false,
        details: null,
        premiumAtRender: state.premium
      };
    }
    return state.booking;
  }

  function bookingGateHTML() {
    return (
      '<div class="booking-head">' +
        "<div>" +
          '<span class="panel-kicker">' + icon("calendar") + " جلسة شرح مباشرة</span>" +
          "<h2>شرح بشري عبر Microsoft Teams</h2>" +
          "<p>اتفق على موعد محدد مع شارح حقيقي، بعد أن تكمل الملخص والفيديو. الجلسة ضمن اشتراك SAL Pro للمادة.</p>" +
        "</div>" +
        '<span class="teams-chip"><span class="teams-dot"></span> Microsoft Teams</span>' +
      "</div>" +
      '<div class="feature-gate">' +
        '<span class="gate-icon">' + icon("lock") + "</span>" +
        '<span class="pill pill-pro">Pro</span>' +
        "<h3>جلسات الشرح المباشر ضمن Pro</h3>" +
        "<p>احجز موعداً يناسبك، وسنرسل لك بطاقة تأكيد وملف تقويم. في هذا النموذج يمكنك تجربة الحجز كاملاً دون دفع.</p>" +
        '<div class="gate-features">' +
          "<span>" + icon("video") + " جلسة فردية</span>" +
          "<span>" + icon("clock") + " 50 دقيقة</span>" +
          "<span>" + icon("calendar") + " موعد تختاره</span>" +
        "</div>" +
        '<div class="gate-actions">' +
          '<button class="btn btn-primary" type="button" data-open-premium>فعّل التجربة الآن</button>' +
          '<a class="btn btn-outline" href="#pricing">عرض الخطط</a>' +
        "</div>" +
      "</div>"
    );
  }

  function bookingFormHTML(course, b) {
    var day = b.days[b.dayIndex];
    var dateLabel = formatArabicDate(day);
    var timeLabel = formatTime12(b.time);
    var name = state.student ? state.student.name : "";
    var email = state.student ? state.student.email : "";
    var dayChips = b.days.map(function (d, i) {
      return '<button class="day-chip' + (i === b.dayIndex ? " is-active" : "") + '" type="button" data-day="' + i + '" aria-pressed="' + (i === b.dayIndex ? "true" : "false") + '">' +
        '<span class="dow">' + WEEKDAYS[d.getDay()] + "</span>" +
        '<span class="dom">' + d.getDate() + "</span>" +
        '<span class="mon">' + MONTHS[d.getMonth()].split(" ")[0] + "</span>" +
      "</button>";
    }).join("");

    var timeChips = SLOT_TIMES.map(function (time, i) {
      var available = slotAvailable(b.dayIndex, i);
      return '<button class="time-chip' + (time === b.time && available ? " is-active" : "") + '" type="button" data-time="' + time + '"' + (available ? "" : " disabled") + ">" + formatTime12(time) + "</button>";
    }).join("");

    var topics = course.summary.map(function (s) {
      return '<option value="' + esc(s.title) + '">' + esc(s.title) + "</option>";
    }).join("");

    return (
      '<div class="booking-head">' +
        "<div>" +
          '<span class="panel-kicker">' + icon("calendar") + " جلسة شرح مباشرة</span>" +
          "<h2>احجز موعدك عبر Microsoft Teams</h2>" +
          "<p>اختر اليوم والوقت، ثم أكمل بياناتك. الجلسة 50 دقيقة مع شارح من فريق SAL.</p>" +
        "</div>" +
        '<span class="teams-chip"><span class="teams-dot"></span> Microsoft Teams</span>' +
      "</div>" +

      '<div class="booking-grid">' +
        '<div class="slot-column">' +
          '<div class="slot-group">' +
            '<h4><span class="slot-step">1</span> اختر اليوم</h4>' +
            '<div class="day-chips" id="dayChips">' + dayChips + "</div>" +
          "</div>" +
          '<div class="slot-group">' +
            '<h4><span class="slot-step">2</span> اختر الوقت</h4>' +
            '<div class="time-chips" id="timeChips">' + timeChips + "</div>" +
            '<div class="booking-summary" style="margin-top:12px">' + icon("calendar") + "<span id=\"bookingSummaryText\">" + esc(dateLabel) + " · " + esc(timeLabel) + "</span></div>" +
          "</div>" +
          '<p class="booking-note" style="margin-top:14px">' + icon("info") + " المواعيد المعروضة بتوقيت الأردن، وتُحجز وفق الاتفاق مع الشارح. في النموذج التجريبي، بعض المواعيد معطّلة لمحاكاة الامتلاء." + "</p>" +
        "</div>" +

        '<form class="booking-form" id="bookingForm" novalidate>' +
          "<h4>3 · بيانات الجلسة</h4>" +
          '<div class="form-row">' +
            '<div class="field"><label for="bkName">الاسم</label><input id="bkName" name="name" type="text" value="' + esc(name) + '" placeholder="اسمك الكامل" autocomplete="name"><span class="field-error" data-error-for="bkName">أدخل اسمك.</span></div>' +
            '<div class="field"><label for="bkEmail">البريد الجامعي</label><input id="bkEmail" name="email" type="email" value="' + esc(email) + '" placeholder="name@ju.edu.jo" dir="ltr" autocomplete="email"><span class="field-error" data-error-for="bkEmail">بريد جامعي مطلوب.</span></div>' +
          "</div>" +
          '<div class="field"><label for="bkTopic">موضوع الجلسة</label><select id="bkTopic" name="topic">' + topics + "</select><span class=\"field-error\" data-error-for=\"bkTopic\">اختر موضوعاً.</span></div>" +
          '<div class="field"><label for="bkNotes">ملاحظات أو سؤالك (اختياري)</label><textarea id="bkNotes" name="notes" placeholder="اكتب السؤال أو الجزء الذي تريد التركيز عليه…"></textarea></div>' +
          '<button class="btn btn-primary" type="submit">' + icon("calendar") + " تأكيد الحجز</button>" +
          '<p class="booking-note">' + icon("shield") + " وضع تجريبي: لن يتم إرسال أي بيانات أو دعوة Teams فعلية." + "</p>" +
        "</form>" +
      "</div>"
    );
  }

  function bookingSuccessHTML(course, b) {
    var d = b.details;
    var date = new Date(d.dateISO + "T" + d.time + ":00");
    var teamsLink = "https://teams.microsoft.com/l/meetup-join/sal-demo-" + course.id + "-" + d.code;
    return (
      '<div class="booking-head">' +
        "<div>" +
          '<span class="panel-kicker">' + icon("check-circle") + " تم الحجز بنجاح</span>" +
          "<h2>موعدك مع فريق SAL مؤكد</h2>" +
          "<p>احتفظ ببطاقة الحجز. في النسخة الكاملة سيصلك رابط Teams على بريدك الجامعي قبل الموعد.</p>" +
        "</div>" +
        '<span class="teams-chip"><span class="teams-dot"></span> Microsoft Teams</span>' +
      "</div>" +
      '<div class="booking-success">' +
        '<div class="booking-success-head">' +
          '<span class="success-icon">' + icon("check") + "</span>" +
          "<div><h3>تم تأكيد الجلسة</h3><p>رقم الحجز: " + esc(d.code) + "</p></div>" +
        "</div>" +
        '<div class="ticket">' +
          '<div class="ticket-top">' +
            '<div class="ticket-brand"><span class="ticket-logo">SAL</span><div><strong>Super Assisted Learning</strong><small>جلسة شرح مباشرة · Microsoft Teams</small></div></div>' +
            '<div class="ticket-code">رقم الحجز<strong>' + esc(d.code) + "</strong></div>" +
          "</div>" +
          '<div class="ticket-body">' +
            '<div class="ticket-field"><span>المساق</span><strong>' + esc(course.title) + "</strong></div>" +
            '<div class="ticket-field"><span>الشارح</span><strong>فريق SAL — شارح معتمد</strong></div>' +
            '<div class="ticket-field"><span>التاريخ</span><strong>' + esc(formatArabicDate(date)) + "</strong></div>" +
            '<div class="ticket-field"><span>الوقت</span><strong>' + esc(formatTime12(d.time)) + " · 50 دقيقة</strong></div>" +
            '<div class="ticket-field"><span>الطالب</span><strong>' + esc(d.name) + "</strong></div>" +
            '<div class="ticket-field"><span>الموضوع</span><strong>' + esc(d.topic) + "</strong></div>" +
          "</div>" +
          '<div class="barcode" aria-hidden="true"></div>' +
          '<div class="ticket-link"><span class="ticket-link-label">رابط Teams</span><code id="ticketTeamsLink" dir="ltr">' + esc(teamsLink) + "</code></div>" +
          '<div class="ticket-foot"><span>وضع تجريبي · لا يوجد دفع أو دعوة فعلية</span><span>' + esc(d.email) + "</span></div>" +
          '<div class="ticket-actions">' +
            '<button class="btn btn-primary" type="button" data-ticket-download>' + icon("download") + " أضف للتقويم</button>" +
            '<button class="btn btn-outline" type="button" data-ticket-copy>' + icon("copy") + " نسخ رابط Teams</button>" +
            '<button class="btn btn-ghost" type="button" data-booking-again>' + icon("refresh") + " حجز آخر</button>" +
          "</div>" +
        "</div>" +
        '<div class="booking-again"><p class="booking-note" style="justify-content:center">' + icon("info") + " يمكنك إضافة ملف التقويم (.ics) إلى Google Calendar أو Outlook." + "</p></div>" +
      "</div>"
    );
  }

  function renderBookingPanel(course) {
    var host = $("#bookingPanel");
    if (!host || !course) return;

    if (!state.premium) {
      host.innerHTML = bookingGateHTML();
      return;
    }

    var b = ensureBooking(course);
    b.premiumAtRender = state.premium;
    if (b.done && b.details) {
      host.innerHTML = bookingSuccessHTML(course, b);
    } else {
      host.innerHTML = bookingFormHTML(course, b);
    }
  }

  function selectBookingDay(dayIndex) {
    var course = state.currentCourse;
    var b = state.booking;
    if (!course || !b) return;
    b.dayIndex = dayIndex;
    b.time = firstAvailableTime(dayIndex);
    $$("#dayChips .day-chip").forEach(function (chip, i) {
      chip.classList.toggle("is-active", i === dayIndex);
      chip.setAttribute("aria-pressed", i === dayIndex ? "true" : "false");
    });
    var timeWrap = $("#timeChips");
    if (timeWrap) {
      timeWrap.innerHTML = SLOT_TIMES.map(function (time, i) {
        var available = slotAvailable(dayIndex, i);
        return '<button class="time-chip' + (time === b.time && available ? " is-active" : "") + '" type="button" data-time="' + time + '"' + (available ? "" : " disabled") + ">" + formatTime12(time) + "</button>";
      }).join("");
    }
    updateBookingSummary();
  }

  function selectBookingTime(time) {
    var b = state.booking;
    if (!b) return;
    b.time = time;
    $$("#timeChips .time-chip").forEach(function (chip) {
      chip.classList.toggle("is-active", chip.getAttribute("data-time") === time);
    });
    updateBookingSummary();
  }

  function updateBookingSummary() {
    var b = state.booking;
    var el = $("#bookingSummaryText");
    if (!b || !el) return;
    var day = b.days[b.dayIndex];
    el.textContent = formatArabicDate(day) + " · " + formatTime12(b.time);
  }

  function handleBookingSubmit(event) {
    event.preventDefault();
    var course = state.currentCourse;
    var b = state.booking;
    if (!course || !b) return;

    var nameEl = $("#bkName");
    var emailEl = $("#bkEmail");
    var topicEl = $("#bkTopic");
    var notesEl = $("#bkNotes");
    if (!nameEl || !emailEl || !topicEl) return;

    var name = nameEl.value.trim();
    var email = emailEl.value.trim();
    var topic = topicEl.value;
    var notes = notesEl ? notesEl.value.trim() : "";
    var valid = true;

    if (name.length < 3) { setFieldError(nameEl, "أدخل اسمك الكامل."); valid = false; }
    else setFieldError(nameEl, "");

    if (!JU_EMAIL.test(email)) { setFieldError(emailEl, "استخدم بريدك الجامعي @ju.edu.jo"); valid = false; }
    else setFieldError(emailEl, "");

    if (!topic) { setFieldError(topicEl, "اختر موضوع الجلسة."); valid = false; }
    else setFieldError(topicEl, "");

    if (!valid) {
      var firstInvalid = $(".booking-form .has-error input, .booking-form .has-error select");
      if (firstInvalid) firstInvalid.focus();
      return;
    }

    var day = b.days[b.dayIndex];
    b.done = true;
    b.details = {
      code: "SAL-" + course.code.replace(/\s+/g, "") + "-" + Math.floor(100 + Math.random() * 900),
      name: name,
      email: email,
      topic: topic,
      notes: notes,
      dateISO: toLocalISO(day),
      time: b.time
    };
    renderBookingPanel(course);
    toast("تم تأكيد الحجز. بطاقة التقويم جاهزة للتحميل.", "success");
    var success = $(".booking-success");
    if (success) success.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function downloadBookingICS() {
    var b = state.booking;
    var course = state.currentCourse;
    if (!b || !b.details || !course) return;
    var d = b.details;
    var start = new Date(d.dateISO + "T" + d.time + ":00");
    var end = new Date(start.getTime() + 50 * 60 * 1000);
    var stamp = new Date();
    function icsDate(date) {
      return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
    }
    function icsText(text) {
      return String(text || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
    }
    var lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Super Assisted Learning//SAL//AR",
      "CALSCALE:GREGORIAN",
      "BEGIN:VEVENT",
      "UID:" + d.code + "@sal.ju.edu.jo",
      "DTSTAMP:" + icsDate(stamp),
      "DTSTART:" + icsDate(start),
      "DTEND:" + icsDate(end),
      "SUMMARY:" + icsText("SAL · جلسة شرح " + course.title),
      "DESCRIPTION:" + icsText("جلسة شرح مباشرة عبر Microsoft Teams. رقم الحجز: " + d.code + " — وضع تجريبي."),
      "LOCATION:Microsoft Teams (Online)",
      "STATUS:CONFIRMED",
      "END:VEVENT",
      "END:VCALENDAR"
    ];
    downloadBlob(new Blob([lines.join("\r\n")], { type: "text/calendar;charset=utf-8" }), d.code + ".ics");
    toast("تم تنزيل ملف التقويم.", "success");
  }

  function copyTeamsLink() {
    var b = state.booking;
    var course = state.currentCourse;
    if (!b || !b.details || !course) return;
    var link = "https://teams.microsoft.com/l/meetup-join/sal-demo-" + course.id + "-" + b.details.code;
    copyText(link).then(function (ok) {
      toast(ok ? "تم نسخ رابط Teams التجريبي." : "تعذر النسخ تلقائياً — حدّد رابط Teams من البطاقة.", ok ? "success" : "info");
    });
  }

  /* ============================================================
     COURSE EVENT DELEGATION
     ============================================================ */
  function handleCourseClick(event) {
    var target = event.target;
    if (!state.currentCourse) return;

    var tabBtn = target.closest("[data-tab]");
    if (tabBtn && tabBtn.classList.contains("tab-btn")) {
      setTab(tabBtn.getAttribute("data-tab"), { updateHash: true });
      return;
    }

    var gotoBtn = target.closest("[data-goto-tab]");
    if (gotoBtn) {
      setTab(gotoBtn.getAttribute("data-goto-tab"), { updateHash: true, scroll: true });
      return;
    }

    var sumHead = target.closest(".sum-head");
    if (sumHead) {
      var section = sumHead.closest(".sum-section");
      if (section) {
        var open = section.classList.toggle("is-open");
        sumHead.setAttribute("aria-expanded", open ? "true" : "false");
      }
      return;
    }

    var readBtn = target.closest("[data-read]");
    if (readBtn) {
      var index = parseInt(readBtn.getAttribute("data-read"), 10);
      var course = state.currentCourse;
      toggleRead(course.id, index);
      var nowRead = isRead(course.id, index);
      readBtn.classList.toggle("is-read", nowRead);
      readBtn.innerHTML = icon("check") + (nowRead ? "تمت القراءة" : "علّم كمقروء");
      var sectionEl = readBtn.closest(".sum-section");
      if (sectionEl) sectionEl.classList.toggle("is-read", nowRead);
      updateProgressUI(course);
      toast(nowRead ? "تم تعليم القسم كمقروء." : "تم إلغاء علامة القراءة.", "info");
      return;
    }

    if (target.closest("#printSummary")) {
      window.print();
      return;
    }

    if (handleQuizClick(target)) return;

    var dayBtn = target.closest("[data-day]");
    if (dayBtn) {
      selectBookingDay(parseInt(dayBtn.getAttribute("data-day"), 10));
      return;
    }

    var timeBtn = target.closest("[data-time]");
    if (timeBtn && !timeBtn.disabled) {
      selectBookingTime(timeBtn.getAttribute("data-time"));
      return;
    }

    if (target.closest("[data-ticket-download]")) {
      downloadBookingICS();
      return;
    }

    if (target.closest("[data-ticket-copy]")) {
      copyTeamsLink();
      return;
    }

    if (target.closest("[data-booking-again]")) {
      var bk = state.booking;
      if (bk) {
        bk.done = false;
        bk.details = null;
        bk.time = firstAvailableTime(bk.dayIndex);
      }
      renderBookingPanel(state.currentCourse);
      return;
    }
  }

  function updateSideProCard() {
    var el = $("#sideProCard");
    if (!el || !state.currentCourse) return;
    el.innerHTML = sideProInner(state.currentCourse);
  }

  /* ============================================================
     PRICING + LEAD + GLOBAL EVENTS
     ============================================================ */
  function initLeadForm() {
    var form = $("#leadForm");
    if (!form) return;
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      var input = $("#leadEmail");
      var error = $("#leadError");
      var success = $("#leadSuccess");
      var email = (input.value || "").trim();
      if (!JU_EMAIL.test(email)) {
        if (error) error.classList.add("is-visible");
        if (input) {
          input.setAttribute("aria-invalid", "true");
          input.focus();
        }
        return;
      }
      if (error) error.classList.remove("is-visible");
      if (input) {
        input.setAttribute("aria-invalid", "false");
        input.disabled = true;
      }
      var label = form.querySelector("label");
      var row = form.querySelector(".lead-input");
      if (label) label.hidden = true;
      if (row) row.hidden = true;
      if (success) success.hidden = false;
      store.set("sal_lead", email);
      toast("تم التحقق من أهليتك. سجّلناك في قائمة الاهتمام.", "success");
    });
    var input = $("#leadEmail");
    if (input) {
      input.addEventListener("input", function () {
        var error = $("#leadError");
        if (error) error.classList.remove("is-visible");
        input.setAttribute("aria-invalid", "false");
      });
    }
  }

  function closeMobileMenu() {
    var menu = $("#mobileMenu");
    var toggle = $("#menuToggle");
    if (!menu) return;
    menu.classList.remove("is-open");
    menu.setAttribute("aria-hidden", "true");
    document.body.classList.remove("menu-open");
    if (toggle) {
      toggle.setAttribute("aria-expanded", "false");
      toggle.setAttribute("aria-label", "فتح القائمة");
      toggle.innerHTML = icon("menu");
    }
  }

  function toggleMobileMenu() {
    var menu = $("#mobileMenu");
    var toggle = $("#menuToggle");
    if (!menu) return;
    var open = !menu.classList.contains("is-open");
    menu.classList.toggle("is-open", open);
    menu.setAttribute("aria-hidden", open ? "false" : "true");
    document.body.classList.toggle("menu-open", open);
    if (toggle) {
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
      toggle.setAttribute("aria-label", open ? "إغلاق القائمة" : "فتح القائمة");
      toggle.innerHTML = icon(open ? "close" : "menu");
    }
  }

  /* ============================================================
     SCROLL / HEADER
     ============================================================ */
  function initScroll() {
    var ticking = false;
    var header = $("#siteHeader");
    var progress = $("#scrollProgress");
    var navSections = ["home", "why", "library", "pricing", "vision", "team"];

    function frame() {
      ticking = false;
      var y = window.scrollY || window.pageYOffset;
      if (header) header.classList.toggle("is-scrolled", y > 8);

      var height = document.documentElement.scrollHeight - window.innerHeight;
      if (progress) progress.style.width = (height > 0 ? clamp((y / height) * 100, 0, 100) : 0) + "%";

      if (!state.currentCourse) {
        var current = "home";
        navSections.forEach(function (id) {
          var el = document.getElementById(id);
          if (el && el.getBoundingClientRect().top <= 170) current = id;
        });
        updateNavActive(current);
      }
    }

    window.addEventListener("scroll", function () {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(frame);
      }
    }, { passive: true });
    window.addEventListener("resize", function () {
      if (window.innerWidth > 980) closeMobileMenu();
    });
    frame();
  }

  /* ============================================================
     INIT / BINDINGS
     ============================================================ */
  function init() {
    applyTheme(state.theme, false);
    updateAuthUI();
    updatePremiumUI();
    renderCourses();
    renderComingSoon();
    initLeadForm();
    initScroll();
    initCounters();
    observeReveals(document);

    // theme
    var themeToggle = $("#themeToggle");
    if (themeToggle) {
      themeToggle.addEventListener("click", function () {
        applyTheme(state.theme === "dark" ? "light" : "dark", true);
      });
    }

    // mobile menu
    var menuToggle = $("#menuToggle");
    if (menuToggle) menuToggle.addEventListener("click", toggleMobileMenu);
    $$(".mobile-nav a, .mobile-actions .btn").forEach(function (el) {
      el.addEventListener("click", closeMobileMenu);
    });

    // hero search
    var heroSearch = $("#heroSearch");
    if (heroSearch) {
      heroSearch.addEventListener("submit", function (event) {
        event.preventDefault();
        var value = ($("#heroSearchInput") || {}).value || "";
        state.filter = "all";
        $$("#libraryFilters button").forEach(function (btn) {
          btn.setAttribute("aria-pressed", btn.getAttribute("data-filter") === "all" ? "true" : "false");
        });
        updateSearch(value.trim());
        navigateSection("library");
      });
    }

    // library
    $$("#libraryFilters button").forEach(function (btn) {
      btn.addEventListener("click", function () { setFilter(btn.getAttribute("data-filter")); });
    });
    var libSearch = $("#librarySearch");
    if (libSearch) {
      libSearch.addEventListener("input", function () { updateSearch(libSearch.value); });
    }
    var clearSearch = $("#librarySearchClear");
    if (clearSearch) {
      clearSearch.addEventListener("click", function () {
        var input = $("#librarySearch");
        if (input) input.value = "";
        updateSearch("");
        if (input) input.focus();
      });
    }
    var reset = $("#libraryReset");
    if (reset) reset.addEventListener("click", resetLibrary);

    // course cards
    var grid = $("#courseGrid");
    if (grid) {
      grid.addEventListener("click", function (event) {
        var card = event.target.closest("[data-course-id]");
        if (card) {
          var id = card.getAttribute("data-course-id");
          if (location.hash === "#course/" + id) route();
          else location.hash = "#course/" + id;
        }
      });
      grid.addEventListener("keydown", function (event) {
        if (event.key !== "Enter" && event.key !== " ") return;
        var card = event.target.closest("[data-course-id]");
        if (!card) return;
        event.preventDefault();
        var id = card.getAttribute("data-course-id");
        if (location.hash === "#course/" + id) route();
        else location.hash = "#course/" + id;
      });
    }

    // compare tabs
    $$("[data-panel-target]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var target = btn.getAttribute("data-panel-target");
        $$("[data-panel-target]").forEach(function (other) {
          other.setAttribute("aria-selected", other === btn ? "true" : "false");
        });
        $$("[data-panel]").forEach(function (panel) {
          panel.classList.toggle("is-active", panel.getAttribute("data-panel") === target);
        });
      });
    });

    // auth
    var authForm = $("#authForm");
    if (authForm) {
      authForm.addEventListener("submit", handleAuthSubmit);
      authForm.addEventListener("input", function (event) {
        var field = event.target.closest(".field");
        if (field) {
          field.classList.remove("has-error");
          var err = field.querySelector(".field-error");
          if (err) err.classList.remove("is-visible");
          event.target.setAttribute("aria-invalid", "false");
        }
      });
    }
    var continueBtn = $("#accountContinue");
    if (continueBtn) {
      continueBtn.addEventListener("click", function () {
        closeModal($("#authModal"));
        if (!state.currentCourse) navigateSection("library");
      });
    }
    var logoutBtn = $("#accountLogout");
    if (logoutBtn) logoutBtn.addEventListener("click", handleLogout);

    // premium
    var premiumBtn = $("#premiumActivateBtn");
    if (premiumBtn) premiumBtn.addEventListener("click", togglePremium);
    var proBtn = $("#proPlanBtn");
    if (proBtn) proBtn.addEventListener("click", openPremium);

    // course view delegation
    var courseView = $("#courseView");
    if (courseView) {
      courseView.addEventListener("click", handleCourseClick);
      courseView.addEventListener("submit", function (event) {
        if (event.target && event.target.id === "bookingForm") handleBookingSubmit(event);
      });
      courseView.addEventListener("input", function (event) {
        var field = event.target.closest(".field");
        if (field) {
          field.classList.remove("has-error");
          var err = field.querySelector(".field-error");
          if (err) err.classList.remove("is-visible");
          event.target.setAttribute("aria-invalid", "false");
        }
      });
    }

    // global delegated actions
    document.addEventListener("click", function (event) {
      if (event.target.closest("[data-open-auth]")) {
        event.preventDefault();
        openAuth();
        return;
      }
      if (event.target.closest("[data-open-premium]") || event.target.closest("[data-open-pro]")) {
        event.preventDefault();
        openPremium();
        return;
      }
      var close = event.target.closest("[data-close-modal]");
      if (close) {
        closeModal(close.closest(".modal"));
        return;
      }
      var social = event.target.closest("[data-social]");
      if (social) {
        event.preventDefault();
        toast("حسابات SAL الرسمية ستُعلن قريباً. تابعنا هنا عند الإطلاق.", "info");
        return;
      }
      var notify = event.target.closest("[data-notify]");
      if (notify) {
        event.preventDefault();
        toast("سجّلنا اهتمامك بمساق «" + notify.getAttribute("data-notify") + "». سنبلغك عند إضافته.", "info");
        return;
      }
    });

    // modal backdrop / escape
    $$(".modal").forEach(function (modal) {
      modal.addEventListener("click", function (event) {
        if (event.target.classList.contains("modal-backdrop")) closeModal(modal);
      });
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape") {
        var modal = $(".modal.is-open");
        if (modal) closeModal(modal);
        else closeMobileMenu();
      }
      trapFocus(event);
    });

    // routing
    window.addEventListener("hashchange", route);
    route();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
