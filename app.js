/* Local study reader. No model API or external library is required. */
(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const $$ = selector => [...document.querySelectorAll(selector)];
  const source = window.SOURCE_DATA || { documents: [], summary: {} };
  const study = window.STUDY_DATA || {};
  const documents = Array.isArray(source.documents) ? source.documents : [];
  const days = Array.isArray(study.days) ? study.days : [];
  const phrases = Array.isArray(study.phrases) ? study.phrases : [];
  const lessons = Array.isArray(study.lessons) ? study.lessons : [];
  const key = 'high-english-interview-study-v1';
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(key) || '{}') || {}; } catch (_) { saved = {}; }
  const savedRate = Number(saved.rate);
  const rateWasDefault = saved.audioSpeedVersion !== 2 && savedRate === 0.8;
  const courseMigrated = !!study.courseVersion && Object.keys(saved).length > 0 && saved.courseVersion !== study.courseVersion;
  if (courseMigrated) { saved.completed = {}; saved.lessonAnswered = {}; saved.lessonResponses = {}; saved.lesson = 0; }
  const state = {
    view: 'route', day: Number.isInteger(saved.day) ? saved.day : 0,
    documentId: typeof saved.documentId === 'string' ? saved.documentId : '',
    pages: saved.pages && typeof saved.pages === 'object' ? saved.pages : {},
    completed: saved.completed && typeof saved.completed === 'object' ? saved.completed : {},
    practiced: saved.practiced && typeof saved.practiced === 'object' ? saved.practiced : {},
    favorites: Array.isArray(saved.favorites) ? saved.favorites.filter(item => item && typeof item.text === 'string') : [],
    lesson: Number.isInteger(saved.lesson) ? saved.lesson : 0,
    lessonAnswered: saved.lessonAnswered && typeof saved.lessonAnswered === 'object' ? saved.lessonAnswered : {},
    lessonResponses: saved.lessonResponses && typeof saved.lessonResponses === 'object' ? saved.lessonResponses : {},
    rate: !rateWasDefault && [0.65, 0.8, 1, 1.1].includes(savedRate) ? savedRate : 1,
    language: 'en',
    voiceByLanguage: { en: typeof saved.voiceByLanguage?.en === 'string' ? saved.voiceByLanguage.en : typeof saved.voice === 'string' ? saved.voice : '', zh: typeof saved.voiceByLanguage?.zh === 'string' ? saved.voiceByLanguage.zh : '' },
    voiceChoiceByLanguage: { en: saved.voiceChoiceByLanguage?.en === true || saved.voiceChoice === true, zh: saved.voiceChoiceByLanguage?.zh === true }, mode: 'sentence',
    selection: null, activeLine: null, speechToken: 0, readingPage: false,
    timer: { preset: 0, seconds: 1200, running: false, deadline: 0, interval: null }
  };
  state.day = Math.max(0, Math.min(state.day, Math.max(0, days.length - 1)));
  state.lesson = Math.max(0, Math.min(state.lesson, Math.max(0, lessons.length - 1)));
  const searchIndex = new Map(documents.map(doc => [doc.id,
    [doc.title, doc.group, doc.note, doc.priority, ...(doc.aliases || []), ...(doc.pages || []).map(page => page.text || '')].join(' ').toLowerCase()
  ]));
  const presets = [
    { name: '备课', minutes: 20, hint: '看清题本基本要求，确定目标、重难点、教学流程与板书。计时只模拟备课时间。' },
    { name: '结构化', minutes: 5, hint: '模拟回答规定问题。先说判断和处理原则，再给出具体行动；不必把每题拖到固定分钟数。' },
    { name: '试讲', minutes: 10, hint: '按题本要求进行无生试讲。要让考官看到教学活动、任务指令、反馈和知识落实。' },
    { name: '答辩', minutes: 5, hint: '简洁回答追问，说明教学依据。具体时长与安排听从现场考官。' }
  ];
  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attrs)) {
      if (value === undefined || value === null) continue;
      if (name === 'text') node.textContent = String(value);
      else if (name === 'class') node.className = value;
      else if (name === 'onClick') node.addEventListener('click', value);
      else if (name === 'onChange') node.addEventListener('change', value);
      else if (name === 'checked') node.checked = !!value;
      else if (name === 'disabled') node.disabled = !!value;
      else node.setAttribute(name, String(value));
    }
    for (const child of Array.isArray(children) ? children : [children]) {
      if (child === undefined || child === null) continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }
  function clear(node) { node.replaceChildren(); return node; }
  function persist() {
    try { localStorage.setItem(key, JSON.stringify({ courseVersion: study.courseVersion, day: state.day, documentId: state.documentId, pages: state.pages, completed: state.completed, practiced: state.practiced, favorites: state.favorites, lesson: state.lesson, lessonAnswered: state.lessonAnswered, lessonResponses: state.lessonResponses, rate: state.rate, audioSpeedVersion: 2, language: 'en', voiceByLanguage: state.voiceByLanguage, voiceChoiceByLanguage: state.voiceChoiceByLanguage })); }
    catch (_) { /* Reading remains available if the browser blocks storage. */ }
  }
  function safeLocalPath(value) {
    if (typeof value !== 'string' || !value || value.includes('..') || /^(?:[a-z]+:|\/)/i.test(value)) return null;
    return value.split('/').map(encodeURIComponent).join('/');
  }
  function button(text, onClick, style = 'quiet-button') { return el('button', { class: style, text, onClick }); }
  function heading(kicker, title, description) {
    return el('div', { class: 'page-heading' }, [el('div', {}, [el('span', { class: 'eyebrow', text: kicker }), el('h1', { text: title }), description ? el('p', { class: 'intro-copy', text: description }) : null])]);
  }
  let offlineText = '首次联网打开后，可保存课程、题目文字和英语示范音频离线使用。';
  let materialDownloadText = '';
  let materialBytes = 0;
  let materialDownloadBusy = false;
  function renderOfflineCard() {
    const card = el('div', { class: 'offline-card card' });
    card.append(el('h3', { text: '离线学习与学习记录' }), el('p', { class: 'offline-status', role: 'status', text: offlineText }));
    card.append(el('p', { class: 'small muted', text: '课程和记录保存在这台设备。换设备先联网打开同一网址，再导入学习记录；完全离线时不会自动跨设备同步。任意单词点读需设备自带离线英语音色；已附的示范音频不依赖系统语音。' }));
    const saveMaterials = button(materialDownloadBusy ? '正在保存原件…' : `保存全部原件与扫描图${materialBytes ? `（约${(materialBytes/1048576).toFixed(1)} MB）` : ''}`, async () => {
      if (!('serviceWorker' in navigator)) { updateOfflineText('此浏览器不支持离线安装；请使用当前版本 Safari、Chrome 或 Edge。'); return; }
      if (!navigator.onLine) { updateOfflineText('保存全部原件需要联网；已缓存的课程仍可继续。'); return; }
      const registration = await navigator.serviceWorker.ready;
      const worker = navigator.serviceWorker.controller || registration.active;
      if (!worker) { updateOfflineText('离线课程还在准备，请稍后重试。'); return; }
      materialDownloadBusy = true; renderRoute(); worker.postMessage({type:'CACHE_MATERIALS'});
    });
    saveMaterials.disabled = materialDownloadBusy;
    card.append(el('div', { class: 'inline-actions' }, [saveMaterials, button('导出学习记录', exportProgress)]));
    card.append(el('p', { class: 'small muted material-download-status', role: 'status', text: materialDownloadText || '原件体积较大，可选保存；不保存也能离线学习课程、读题和练英语音频。浏览器清理数据会移除离线副本。' }));
    return card;
  }
  function updateOfflineText(value) {
    offlineText = value; $$('.offline-status').forEach(node => { node.textContent = value; });
  }
  async function initializeOffline() {
    if (!('serviceWorker' in navigator) || !window.isSecureContext) { updateOfflineText('当前打开方式不支持离线安装；公开 HTTPS 网站首次联网打开后才能保存离线课程。'); return; }
    navigator.serviceWorker.addEventListener('message', event => {
      const data = event.data || {};
      if (data.type === 'CORE_READY') updateOfflineText('课程、题目文字与英语示范音频已保存，可离线打开。');
      if (data.type === 'MATERIAL_PROGRESS' || data.type === 'MATERIAL_DONE') {
        materialDownloadText = `原件保存：${data.done}/${data.total}，${(data.bytes/1048576).toFixed(1)}/${(data.totalBytes/1048576).toFixed(1)} MB${data.failed ? `；${data.failed}项未成功，可联网重试` : ''}`;
        $$('.material-download-status').forEach(node => { node.textContent = materialDownloadText; });
        if (data.type === 'MATERIAL_DONE') { materialDownloadBusy = false; renderRoute(); }
      }
    });
    try {
      const registration = await navigator.serviceWorker.register('./service-worker.js');
      await navigator.serviceWorker.ready;
      const worker = navigator.serviceWorker.controller || registration.active;
      if (worker) worker.postMessage({type:'STATUS'});
      if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
      fetch('./offline-materials.json').then(response => response.json()).then(manifest => { materialBytes = Number(manifest.bytes || 0); if (state.view === 'route') renderRoute(); }).catch(() => {});
    } catch (_) { updateOfflineText('本次离线保存未成功；请联网刷新后重试。当前记录仍保存在本设备。'); }
  }
  function setView(name) {
    if (!['route', 'reader', 'practice', 'timer', 'coach'].includes(name)) name = 'route';
    state.view = name;
    $$('.view').forEach(node => { node.hidden = node.id !== `view-${name}`; });
    $$('.nav-item').forEach(node => { node.classList.toggle('active', node.dataset.view === name); node.setAttribute('aria-current', node.dataset.view === name ? 'page' : 'false'); });
    const titles = { route: '每天学什么已经排好，按顺序完成即可', reader: '资料备查 · 英语原文可以点读', practice: '把常用课堂话术练到能够自然说出来', timer: '练习完整流程，也练习独立完成', coach: '一次只学一节，答完再往下走' };
    $('#view-kicker').textContent = titles[name];
    if (name === 'practice') renderPractice();
    if (name === 'timer') updateTimer();
    if (name === 'coach') renderCoach();
    if (location.hash !== `#${name}`) history.replaceState(null, '', `#${name}`);
  }
  function totalMinutes() { return days.reduce((sum, day) => sum + (day.blocks || []).reduce((n, block) => n + Number(block.minutes || 0), 0), 0); }
  function doneMinutes() { return days.reduce((sum, day, di) => sum + (day.blocks || []).reduce((n, block, bi) => n + (state.completed[`${di}-${bi}`] ? Number(block.minutes || 0) : 0), 0), 0); }
  function routeProgress() {
    const total = totalMinutes(); const done = doneMinutes();
    return { total, done, percent: total ? Math.min(100, Math.round(done / total * 100)) : 0 };
  }
  function openMatchingDocument(reference) {
    const doc = documents.find(d => d.id === reference) || documents.find(d => d.title.includes(reference)) || documents.find(d => (d.aliases || []).some(path => path.includes(reference)));
    if (doc) selectDocument(doc.id);
    else { $('#file-search').value = reference; renderFileList(); }
    setView('reader');
  }
  function openLesson(reference) {
    const index = lessons.findIndex(item => item.id === reference || item.title === reference);
    if (index < 0) return;
    state.lesson = index; persist(); setView('coach');
    $('#view-coach').scrollIntoView({ block: 'start' });
  }
  function startSelectedDay() {
    const day = days[state.day];
    const references = (day?.blocks || []).flatMap(block => block.lessonIds || []);
    const reference = references.find(ref => !state.lessonAnswered[ref]) || references[0];
    if (reference) openLesson(reference); else setView('coach');
  }
  function renderRoute() {
    const host = clear($('#view-route')); const overview = study.overview || {};
    const progress = routeProgress();
    host.append(el('div', { class: 'hero' }, [
      el('div', {}, [el('span', { class: 'eyebrow', text: overview.kicker || '12 月 1 日 — 12 月 5 日' }), el('h1', { text: overview.title || '今日课程' }), el('p', { text: overview.subtitle || '按顺序完成今天的小节。每节先看讲解，再作答和开口练习。' }), button('开始今天第一节 →', startSelectedDay, 'primary-button')]),
      el('div', { class: 'hero-stats' }, [el('div', { class: 'stat' }, [el('strong', { text: String(days.length || 5) }), el('span', { text: '天 · 冲刺窗口' })]), el('div', { class: 'stat' }, [el('strong', { text: String(progress.total ? progress.total / 60 : 20) }), el('span', { text: '小时 · 总预算' })]), el('div', { class: 'stat' }, [el('strong', { text: `${progress.percent}%` }), el('span', { text: '计划任务已完成' })])])
    ]));
    if (courseMigrated) host.append(el('p', { class: 'small muted', text: '课程已整合，旧资料收藏和页码保留；课程完成状态从新课程开始。' }));
    if (overview.notice) host.append(el('div', { class: 'notice', text: overview.notice }));
    if (overview.examTime) host.append(el('p', { class: 'small muted', text: `你的考试安排：${overview.examTime}` }));
    host.append(renderOfflineCard());
    host.append(el('div', { class: 'section-line' }, [el('h2', { text: '按顺序学，不用自己选资料' }), el('span', { class: 'muted small', text: `已完成 ${progress.done} / ${progress.total || 1200} 分钟任务` })]));
    host.append(el('div', { class: 'progress-track' }, [el('div', { class: 'progress-fill', style: `width:${progress.percent}%` })]));
    const tabs = el('div', { class: 'day-tabs', style: 'margin-top:20px' });
    days.forEach((day, index) => tabs.append(button('', () => { state.day = index; persist(); renderRoute(); }, `day-tab${state.day === index ? ' active' : ''}`)));
    [...tabs.children].forEach((node, index) => { node.append(el('strong', { text: days[index].date || `第 ${index + 1} 天` }), el('small', { text: days[index].shortTitle || `${(days[index].blocks || []).reduce((sum, b) => sum + Number(b.minutes || 0), 0)} 分钟` })); });
    host.append(tabs);
    const grid = el('div', { class: 'route-grid' });
    const day = days[state.day];
    const dayCard = el('div', { class: 'card day-card' });
    if (!day) dayCard.append(el('p', { class: 'empty-state', text: '学习路线尚未载入。请确认 study-data.js 与本页面在同一文件夹中。' }));
    else {
      dayCard.append(el('span', { class: 'eyebrow', text: day.date || `第 ${state.day + 1} 天` }), el('h2', { text: day.title || '今日任务' }));
      if (day.goal || day.description) dayCard.append(el('p', { text: day.goal || day.description }));
      (day.blocks || []).forEach((block, bi) => {
        const taskKey = `${state.day}-${bi}`;
        const checkbox = el('input', { type: 'checkbox', checked: state.completed[taskKey], 'aria-label': `标记完成：${block.title}`, onChange: event => { state.completed[taskKey] = event.target.checked; persist(); renderRoute(); } });
        const content = el('div', {}, [el('h3', { text: block.title }), el('p', { text: block.task || block.description || '' })]);
        if (block.doneCriteria) content.append(el('p', { class: 'criterion', text: `做到这一步：${block.doneCriteria}` }));
        if (Array.isArray(block.lessonIds) && block.lessonIds.length) {
          const links = block.lessonIds.map((ref, li) => {
            const lesson = lessons.find(item => item.id === ref || item.title === ref);
            return button(lesson ? `${li + 1}. ${lesson.title}` : '进入这一节', () => openLesson(ref), li === 0 ? 'primary-button' : 'quiet-button');
          });
          content.append(el('div', { class: 'inline-actions course-actions' }, links));
        }
        const references = block.docIds || block.materials || block.references || [];
        if (Array.isArray(references) && references.length) content.append(el('div', { class: 'inline-actions', style: 'margin-top:10px' }, references.map(ref => button(typeof ref === 'object' ? ref.title : ref, () => openMatchingDocument(typeof ref === 'object' ? ref.id || ref.title : ref)))));
        dayCard.append(el('div', { class: `task-item${state.completed[taskKey] ? ' done' : ''}` }, [checkbox, content, el('span', { class: 'minutes', text: `${block.minutes} 分钟` })]));
      });
      if (day.review) dayCard.append(el('p', { class: 'review-note', text: `间隔复习：${day.review}` }));
      if (Array.isArray(day.optionalBlocks) && day.optionalBlocks.length) {
        dayCard.append(el('h3', { class: 'optional-title', text: '有余力再做 · 不计入必做计划' }));
        day.optionalBlocks.forEach((block, bi) => {
          const taskKey = `optional-${state.day}-${bi}`;
          const checkbox = el('input', { type: 'checkbox', checked: state.completed[taskKey], 'aria-label': `可选任务：${block.title}`, onChange: event => { state.completed[taskKey] = event.target.checked; persist(); renderRoute(); } });
          const content = el('div', {}, [el('h3', { text: block.title }), el('p', { text: block.task || '' }), block.doneCriteria ? el('p', { class: 'criterion', text: `做到这一步：${block.doneCriteria}` }) : null]);
          dayCard.append(el('div', { class: `task-item${state.completed[taskKey] ? ' done' : ''}` }, [checkbox, content, el('span', { class: 'minutes', text: `可选 ${block.minutes} 分钟` })]));
        });
      }
      if (day.fallback || day.fastRoute) dayCard.append(el('div', { class: 'notice', text: day.fallback || day.fastRoute }));
    }
    grid.append(dayCard);
    const aside = el('div', { class: 'route-aside' });
    const rubric = overview.rubric || study.rubric || [];
    if (Array.isArray(rubric) && rubric.length) {
      const card = el('div', { class: 'card aside-card' }, [el('h3', { text: '按评分项目安排练习' })]);
      rubric.forEach(item => card.append(el('details', { class: 'rubric-details' }, [el('summary', {}, [el('div', { class: 'rubric-row' }, [el('span', { text: `${item.name} ＋` }), el('strong', { text: `${item.weight ?? item.score ?? ''}${String(item.weight ?? item.score ?? '').includes('%') ? '' : ' 分'}` })])]), el('p', { text: item.advice || '' })])));
      card.append(el('p', { text: overview.rubricNote || '这是评分项目权重，不是结构化、试讲、答辩三个环节各自的分值。' }));
      aside.append(card);
    }
    const flow = overview.flow || study.flow || [];
    if (Array.isArray(flow) && flow.length) {
      const card = el('div', { class: 'card aside-card' }, [el('h3', { text: '现场流程，先记住顺序' })]);
      flow.forEach((step, index) => card.append(el('details', { class: 'rubric-details' }, [el('summary', {}, [el('div', { class: 'rubric-row' }, [el('span', { text: `${index + 1}. ${step.step || step.name || step.title || ''}` }), el('strong', { text: step.minutes ? typeof step.minutes === 'number' ? `${step.minutes} 分钟` : step.minutes : step.duration || '' })])]), el('p', { text: step.detail || '' })])));
      if (overview.flowNote) card.append(el('p', { text: overview.flowNote }));
      aside.append(card);
    }
    const notes = overview.notes || study.notes || [];
    if (notes.length) aside.append(el('div', { class: 'card aside-card' }, [el('h3', { text: '这几天的取舍' }), el('ul', {}, notes.map(note => el('li', { text: typeof note === 'string' ? note : note.text || note.title || '' })))]));
    if (!aside.children.length) aside.append(el('div', { class: 'card aside-card' }, [el('h3', { text: '学习顺序' }), el('p', { text: '先练能直接开口的课堂语言，再用题本完成独立备课和试讲。文件库用来定位和查漏，不必从第一页顺读到最后。' })]));
    grid.append(aside); host.append(grid);
    const spacedReview = overview.spacedReview || [];
    if (spacedReview.length) host.append(el('div', { class: 'card sources-card' }, [el('h3', { text: '按间隔复习，但每次先闭卷提取' }), el('ul', { class: 'timer-checks' }, (Array.isArray(spacedReview) ? spacedReview : [spacedReview]).map(text => el('li', { text })))]));
    if (Array.isArray(study.materialRoutes) && study.materialRoutes.length) host.append(el('div', { class: 'material-routes' }, study.materialRoutes.map(route => el('div', { class: 'card aside-card' }, [el('h3', { text: route.title }), el('p', { text: route.text })]))));
    const sources = study.sources || [];
    if (sources.length) {
      const list = el('div', { class: 'source-links' });
      sources.forEach(item => {
        if (/^https?:\/\//i.test(item.url || '')) list.append(el('a', { href: item.url, text: item.title || item.url, target: '_blank', rel: 'noopener noreferrer' }));
      });
      host.append(el('div', { class: 'card sources-card' }, [el('h3', { text: '流程与评分依据' }), el('p', { text: '全国通用大纲与地方公告分开核对；报到时间、地点和携带物品以你本人的准考证与考点通知为准。' }), list]));
    }
  }
  function selectedDocument() { return documents.find(doc => doc.id === state.documentId) || documents[0]; }
  function documentExtent(doc) { return doc.pagination === 'rendered' ? `${doc.pageCount || (doc.pages || []).length} 页` : /^(doc|docx)$/i.test(doc.kind) ? '全文 · 不按原文档分页' : /^(png|jpe?g)$/i.test(doc.kind) ? '1 张图' : `${doc.pageCount || (doc.pages || []).length} 页`; }
  function pageNumber(doc) { return Math.max(1, Math.min(Number(state.pages[doc.id]) || 1, Math.max(1, (doc.pages || []).length))); }
  function renderFileList() {
    const query = $('#file-search').value.trim().toLowerCase(); const group = $('#group-filter').value; const priority = $('#priority-filter').value;
    const results = documents.filter(doc => (!group || doc.group === group) && (!priority || doc.priority === priority) && (!query || searchIndex.get(doc.id).includes(query)));
    const list = clear($('#file-list'));
    $('#doc-count').textContent = `${documents.length} 份去重资料`;
    $('#library-status').textContent = `显示 ${results.length} 份 · 逐份保留原件入口`;
    const priorityOrder = { '先练': 0, '查漏': 1, '备查': 2 };
    results.sort((a, b) => (priorityOrder[a.priority] ?? 3) - (priorityOrder[b.priority] ?? 3));
    results.forEach(doc => {
      const labels = [doc.priority, doc.group, documentExtent(doc), doc.status === 'text' ? '文字版' : doc.status === 'unreadable' ? '待核对' : '含识别文字'].filter(Boolean);
      list.append(el('button', { class: `file-item${state.documentId === doc.id ? ' active' : ''}`, onClick: () => selectDocument(doc.id) }, [el('strong', { text: doc.title }), el('small', { text: labels.join(' · ') })]));
    });
    if (!results.length) list.append(el('p', { class: 'empty-state', text: '没有找到匹配资料。试试课型关键词，或清空搜索。' }));
  }
  function englishText(text) {
    const parts = String(text).match(/[A-Za-z][A-Za-z0-9\s’'“”".,;:!?()\[\]{}\/\-–—%&+*=<>…]*/g) || [];
    return parts.map(part => part.trim()).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  }
  function spokenText(text, language = state.language) {
    return englishText(text);
  }
  function readingChunks(text) {
    const rawLines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
    const combined = [];
    rawLines.forEach(raw => {
      const line = raw.trimEnd();
      const previous = combined[combined.length - 1];
      const latinShare = value => ((value.match(/[A-Za-z]/g) || []).length / Math.max(value.replace(/\s/g, '').length, 1));
      if (previous && line.trim() && latinShare(previous) > .75 && latinShare(line) > .75 && /[A-Za-z,]$/.test(previous) && /^[a-z]/.test(line.trim()) && !/^\s*(?:\d+[.)、]|[-•])/.test(line)) combined[combined.length - 1] = `${previous} ${line.trim()}`;
      else combined.push(line);
    });
    return combined.flatMap(line => line && !/[\u3400-\u9fff]/.test(line) ? line.split(/(?<=[.!?])\s+(?=[A-Z][a-z])/u) : [line]);
  }
  function addWordSpans(node, text) {
    const regex = /[A-Za-z]+(?:[’'\-][A-Za-z]+)*/g; let cursor = 0;
    for (const match of text.matchAll(regex)) {
      if (match.index > cursor) node.append(document.createTextNode(text.slice(cursor, match.index)));
      node.append(el('span', { class: 'english-word', 'data-word': match[0], text: match[0] })); cursor = match.index + match[0].length;
    }
    if (cursor < text.length) node.append(document.createTextNode(text.slice(cursor)));
  }
  function selectDocument(id) {
    if (!documents.some(doc => doc.id === id)) return;
    stopSpeech(false); state.documentId = id; state.selection = null; persist(); renderFileList(); renderPage();
  }
  function renderPage() {
    const doc = selectedDocument(); if (!doc) return;
    state.documentId = doc.id;
    const current = pageNumber(doc); const pages = doc.pages || []; const page = pages[current - 1];
    $('#document-title').textContent = doc.title;
    $('#document-group').textContent = [doc.priority, doc.group].filter(Boolean).join(' · ');
    $('#document-meta').textContent = `${documentExtent(doc)} · ${doc.kind || ''} · ${(doc.aliases || []).length ? `${(doc.aliases || []).length + 1} 个路径合并显示` : '独立资料'}`;
    $('#page-input').value = current; $('#page-input').max = Math.max(1, pages.length); $('#page-total').textContent = pages.length;
    $('#page-unit').textContent = doc.pagination === 'rendered' ? '页' : /^(doc|docx)$/i.test(doc.kind) ? '段（全文）' : /^(png|jpe?g)$/i.test(doc.kind) ? '张' : '页';
    $('#prev-page').disabled = current <= 1; $('#next-page').disabled = current >= pages.length;
    const originalPath = safeLocalPath(doc.renderedPdf || doc.original);
    $('#original-link').hidden = !originalPath;
    if (originalPath) $('#original-link').href = originalPath;
    $('#original-link').textContent = doc.renderedPdf ? '查看分页 PDF ↗' : doc.compressed ? '完整分页副本（压缩） ↗' : '查看原件 ↗';
    const notices = [];
    if (doc.note) notices.push(doc.note);
    if (page && page.warning) notices.push(page.warning);
    if (page && state.language === 'en') {
      const chineseCount = (String(page.text || '').match(/[\u3400-\u9fff]/gu) || []).length;
      const englishCount = (String(page.text || '').match(/[A-Za-z]/g) || []).length;
      if (chineseCount > englishCount * 3 && chineseCount > 20) notices.push('本页以中文为主；中文内容只供阅读和查题，不提供中文朗读。需要练发音，请选择含英语原文的题页。');
    }
    if (page && page.method === 'ocr') notices.push('本页文字由图片识别，可能出现漏字、错字或音标失真。点读前请对照原图，英文发音以核对后的单词为准。');
    if (!page || page.method === 'unreadable' || !String(page.text || '').trim()) notices.push('本页暂无可靠文字，请查看原件或展开原图。');
    $('#ocr-warning').hidden = !notices.length; $('#ocr-warning').textContent = notices.join('\n');
    $('#selected-panel').hidden = true;
    const body = clear($('#page-body')); body.classList.toggle('word-mode', state.mode === 'word');
    if (page && page.text) readingChunks(page.text).forEach(text => {
      if (!text.trim()) { body.append(el('div', { style: 'height:10px', 'aria-hidden': 'true' })); return; }
      const spoken = spokenText(text); const row = el('div', { class: `text-line${spoken ? ' speakable' : ''}` });
      addWordSpans(row, text);
      if (spoken) {
        row.tabIndex = 0; row.setAttribute('role', 'button'); row.setAttribute('aria-label', `点读：${spoken}`);
        const activate = event => {
          const word = event.target.closest('[data-word]');
          const value = state.language === 'en' && state.mode === 'word' && word ? word.dataset.word : spoken;
          setSelection(value, { context: text, documentId: doc.id, title: doc.title, page: current, language: state.language }); speak(value, row);
        };
        row.addEventListener('click', activate);
        row.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelection(spoken, { context: text, documentId: doc.id, title: doc.title, page: current, language: state.language }); speak(spoken, row); } });
      }
      body.append(row);
    });
    else body.append(el('p', { class: 'empty-state', text: '请通过「查看原件」阅读本页；有原图时也可在下方展开。' }));
    const imagePath = page && safeLocalPath(page.image);
    $('#page-image-details').hidden = !imagePath; $('#page-image-details').open = false;
    if (imagePath) $('#page-image').src = imagePath; else $('#page-image').removeAttribute('src');
    const aliases = (doc.aliases || []).map(item => typeof item === 'string' ? item : item.path || item.sourcePath || '').filter(Boolean);
    $('#document-aliases').textContent = [doc.sourceNote || '', aliases.length ? `相同内容的其他文件：${aliases.map(path => path.split('/').pop()).join('；')}` : ''].filter(Boolean).join('\n');
    updateMarkedPage();
  }
  function movePage(delta, absolute = false) {
    const doc = selectedDocument(); if (!doc) return;
    const target = absolute ? Number(delta) : pageNumber(doc) + delta;
    if (!Number.isFinite(target)) return;
    state.pages[doc.id] = Math.max(1, Math.min(Math.floor(target), Math.max(1, (doc.pages || []).length)));
    stopSpeech(false); state.selection = null; persist(); renderPage();
  }
  function updateMarkedPage() {
    const doc = selectedDocument(); if (!doc) return;
    const practiced = !!state.practiced[`${doc.id}-${pageNumber(doc)}`];
    $('#mark-page').textContent = practiced ? '✓ 本页已练' : '标记已练'; $('#mark-page').classList.toggle('complete', practiced);
  }
  function status(text, error = false) { $('#speech-status').textContent = text; $('#speech-status').classList.toggle('error', error); $('#global-audio-status').textContent = text; $('#global-player').hidden = false; $('#global-player').classList.toggle('error', error); }
  function setSelection(text, context = {}) {
    state.selection = { text, ...context }; $('#selected-panel').hidden = false; $('#selected-text').textContent = text; updateFavoriteButton();
  }
  function sameFavorite(item, selection) { return item.text.toLowerCase() === selection.text.toLowerCase(); }
  function updateFavoriteButton() {
    const found = state.selection && state.favorites.some(item => sameFavorite(item, state.selection));
    $('#selection-save').textContent = found ? '✓ 已收藏' : '收藏';
  }
  function addFavorite(selection) {
    if (!selection || !selection.text) return;
    const exists = state.favorites.some(item => sameFavorite(item, selection));
    if (!exists) state.favorites.push({ ...selection, created: new Date().toISOString() });
    persist(); updateFavoriteButton();
  }
  let availableVoices = [];
  function languageVoices(language) {
    if (!('speechSynthesis' in window)) return [];
    return window.speechSynthesis.getVoices().filter(voice => /^en(?:[-_]|$)/i.test(voice.lang));
  }
  function preferredVoice(voices, language, selected = '', explicit = false) {
    if (explicit && voices.some(voice => voice.voiceURI === selected)) return voices.find(voice => voice.voiceURI === selected);
    return voices.find(voice => /^Samantha$/i.test(voice.name)) || voices.find(voice => /^Daniel$/i.test(voice.name)) || voices.find(voice => /Google.*English|English.*Google|Natural|Premium|Enhanced/i.test(voice.name)) || voices.find(voice => /^en-US$/i.test(voice.lang)) || voices[0];
  }
  function loadVoices() {
    const select = clear($('#voice-select'));
    if (!('speechSynthesis' in window)) { select.append(el('option', { text: '此浏览器暂不支持朗读', value: '' })); status('此浏览器没有可用的朗读接口。请用 Safari 或 Chrome 打开此文件夹中的 index.html。', true); return; }
    const language = 'en'; const label = '英语';
    select.setAttribute('aria-label', `${label}声音`);
    availableVoices = languageVoices(language);
    if (!availableVoices.length) select.append(el('option', { text: `系统默认${label}声音`, value: '' }));
    availableVoices.forEach(voice => select.append(el('option', { value: voice.voiceURI, text: `${voice.name} · ${voice.lang}` })));
    const chosen = preferredVoice(availableVoices, language, state.voiceByLanguage[language], state.voiceChoiceByLanguage[language]);
    if (chosen) { select.value = chosen.voiceURI; state.voiceByLanguage[language] = chosen.voiceURI; }
  }
  function unhighlight() { $$('.text-line.reading').forEach(node => node.classList.remove('reading')); state.activeLine = null; }
  function stopSpeech(showStatus = true) {
    state.speechToken++; state.readingPage = false;
    if (state.audio) { state.audio.pause(); state.audio.currentTime = 0; state.audio = null; }
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    unhighlight(); $('#speech-pause').textContent = '暂停'; $('#global-pause').textContent = '暂停'; if (showStatus) status('已停止。点击句子或单词可重新朗读。');
  }
  function speak(text, row = null, onEnd = null, append = false) {
    text = englishText(text);
    if (!text || !text.trim()) { status('这段文字没有可朗读的内容。'); return; }
    if (!('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) { status('此浏览器不支持朗读，请用 Safari 或 Chrome 打开页面。', true); return; }
    if (!append) stopSpeech(false);
    const token = state.speechToken;
    const utterance = new SpeechSynthesisUtterance(text);
    const language = 'en';
    const languageLabel = '英语';
    const voice = preferredVoice(languageVoices(language), language, state.voiceByLanguage[language], state.voiceChoiceByLanguage[language]);
    if (voice) { utterance.voice = voice; utterance.lang = voice.lang; } else utterance.lang = 'en-US';
    utterance.rate = state.rate; utterance.pitch = 1; utterance.volume = 1;
    let started = false;
    status(`正在请求${languageLabel}声音…`);
    const startupCheck = setTimeout(() => { if (token === state.speechToken && !started) status(`尚未收到朗读开始反馈。请确认声音已开启，选择另一种${languageLabel}声音，或在 Safari / Chrome 中打开。`, true); }, 6000);
    utterance.onstart = () => {
      clearTimeout(startupCheck); if (token !== state.speechToken) return; started = true;
      unhighlight(); if (row) { row.classList.add('reading'); state.activeLine = row; }
      status(`正在朗读 · ${state.rate} 倍速${voice ? ` · ${voice.name}` : ''}`);
    };
    utterance.onend = () => {
      clearTimeout(startupCheck); if (token !== state.speechToken) return;
      unhighlight(); $('#speech-pause').textContent = '暂停';
      if (onEnd) onEnd(); else status('本次朗读已结束。跟读一遍，再尝试不看原文说出来。');
    };
    utterance.onerror = event => {
      clearTimeout(startupCheck); if (token !== state.speechToken) return;
      unhighlight(); state.readingPage = false; $('#speech-pause').textContent = '暂停';
      status(`朗读没有完成（${event.error || '声音不可用'}）。请选择另一种${languageLabel}声音，或使用 Safari / Chrome。`, true);
    };
    // Keep a reference while speaking; some browsers can otherwise lose callbacks.
    state.utterance = utterance; window.speechSynthesis.speak(utterance);
  }
  function speakPage() {
    const doc = selectedDocument(); if (!doc) return;
    const page = (doc.pages || [])[pageNumber(doc) - 1]; if (!page) return;
    const rows = $$('#page-body .text-line.speakable');
    const queue = rows.map(row => ({ text: spokenText(row.textContent), row })).filter(item => item.text);
    if (!queue.length) { status('本页没有可识别的英语；中文内容只供阅读，不提供朗读。'); return; }
    stopSpeech(false); state.readingPage = true; const token = state.speechToken; let index = 0;
    const next = () => {
      if (token !== state.speechToken || !state.readingPage) return;
      if (index >= queue.length) { state.readingPage = false; status('本页英语连读已结束。'); return; }
      const item = queue[index++];
      setSelection(item.text, { context: item.row.textContent, documentId: doc.id, title: doc.title, page: pageNumber(doc), language: state.language });
      speak(item.text, item.row, next, true);
    }; next();
  }
  function playPhrase(phrase) {
    const audioPath = safeLocalPath(phrase.audio);
    if (!audioPath) { speak(phrase.en); return; }
    stopSpeech(false); const token = state.speechToken;
    const audio = new Audio(audioPath); state.audio = audio; audio.playbackRate = state.rate;
    audio.preload = 'auto';
    let failed = false;
    const fallback = () => {
      if (failed || token !== state.speechToken) return; failed = true;
      if (state.audio === audio) state.audio = null;
      audio.pause(); status('本地音频暂未能播放，正在尝试系统英语朗读。'); speak(phrase.en);
    };
    audio.onplaying = () => { if (token === state.speechToken) status(`正在播放本地英语示范 · ${state.rate} 倍速`); };
    audio.onended = () => { if (token !== state.speechToken) return; state.audio = null; $('#speech-pause').textContent = '暂停'; $('#global-pause').textContent = '暂停'; status('本地示范音频已播放结束。现在跟读，再看中文独立说一遍。'); };
    audio.onerror = fallback;
    status('正在载入本地英语示范音频…'); audio.play().catch(fallback);
  }
  function renderPractice() {
    const host = clear($('#view-practice'));
    host.append(heading('先听 → 跟读 → 遮住原文说', '开口训练', '先练任务指令、提问、反馈和过渡。遇到不会读的词，回到资料点读切换「单词」，加入收藏后反复练。'));
    const phraseSearch = el('input', { type: 'search', placeholder: '查找课堂话术', 'aria-label': '查找课堂话术' });
    const phraseGrid = el('div', { class: 'practice-grid' });
    host.append(el('div', { class: 'practice-heading' }, [el('h2', { text: '可直接开口的课堂英语' }), el('label', { class: 'search-field' }, [el('span', { text: '⌕' }), phraseSearch])]));
    host.append(phraseGrid);
    const renderPhrases = () => {
      clear(phraseGrid); const query = phraseSearch.value.trim().toLowerCase();
      const filtered = phrases.filter(phrase => [phrase.en, phrase.zh, phrase.tip].join(' ').toLowerCase().includes(query));
      filtered.forEach(phrase => {
        const card = el('article', { class: 'card phrase-card' });
        const play = () => playPhrase(phrase);
        const english = el('p', { class: 'en', text: phrase.en, tabindex: 0, role: 'button', 'aria-label': `点读：${phrase.en}`, onClick: play });
        english.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); play(); } });
        card.append(english, el('p', { class: 'zh', text: phrase.zh || '' }));
        if (phrase.tip) card.append(el('p', { class: 'tip', text: phrase.tip }));
        const saveButton = button(state.favorites.some(item => item.text.toLowerCase() === phrase.en.toLowerCase()) ? '✓ 已收藏' : '加入收藏', () => { addFavorite({ text: phrase.en, context: phrase.zh, title: '课堂英语' }); saveButton.textContent = '✓ 已收藏'; renderFavorites(favoritesHost); });
        card.append(el('div', { class: 'phrase-actions' }, [button('▶ 听一句', play), saveButton])); phraseGrid.append(card);
        if (phrase.audio) card.append(el('p', { class: 'audio-note', text: '已附本地英语示范音频 · 语速沿用资料点读设置' }));
      });
      if (!filtered.length) phraseGrid.append(el('p', { class: 'empty-state', text: phrases.length ? '没有找到匹配话术。' : '课堂英语内容尚未载入。' }));
    };
    phraseSearch.addEventListener('input', renderPhrases);
    const favoritesHost = el('div', { class: 'favorites-section' }); host.append(favoritesHost); renderPhrases(); renderFavorites(favoritesHost);
  }
  function renderFavorites(host) {
    clear(host);
    const exportButton = button('导出学习记录', exportProgress);
    const importInput = el('input', { type: 'file', accept: 'application/json,.json', hidden: true });
    importInput.addEventListener('change', async () => {
      const file = importInput.files[0]; if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        if (data.format !== 'high-english-study-progress-v1' || !Array.isArray(data.favorites)) throw new Error('format');
        data.favorites.filter(item => item && typeof item.text === 'string' && item.text.length <= 10000).forEach(addFavorite);
        if (data.practiced && typeof data.practiced === 'object') Object.assign(state.practiced, data.practiced);
        const sameCourse = !study.courseVersion || data.courseVersion === study.courseVersion;
        if (sameCourse) {
          if (data.completed && typeof data.completed === 'object') Object.assign(state.completed, data.completed);
          if (data.lessonAnswered && typeof data.lessonAnswered === 'object') Object.assign(state.lessonAnswered, data.lessonAnswered);
          if (data.lessonResponses && typeof data.lessonResponses === 'object') Object.assign(state.lessonResponses, data.lessonResponses);
          if (Number.isInteger(data.lesson)) state.lesson = Math.max(0, Math.min(data.lesson, lessons.length - 1));
        }
        persist(); renderFavorites(host); renderRoute();
      } catch (_) { alert('这份文件不是可识别的学习记录，请选择本网站导出的 JSON 文件。'); }
    });
    host.append(el('div', { class: 'section-line' }, [el('h2', { text: `我的生词与句子 · ${state.favorites.length}` }), el('div', { class: 'inline-actions' }, [exportButton, button('导入记录', () => importInput.click()), importInput])]));
    const card = el('div', { class: 'card', style: 'padding:7px 24px' });
    if (!state.favorites.length) card.append(el('p', { class: 'empty-state', text: '还没有收藏。点读时选中一句或一个词，再点「收藏」。' }));
    state.favorites.forEach((item, index) => {
      const actions = el('div', { class: 'inline-actions' }, [button('▶ 听', () => speak(item.text)), button('移除', () => { state.favorites.splice(index, 1); persist(); renderFavorites(host); }, 'quiet-button danger-button')]);
      if (item.documentId && documents.some(doc => doc.id === item.documentId)) actions.prepend(button('回原文', () => { state.pages[item.documentId] = item.page || 1; selectDocument(item.documentId); setView('reader'); }));
      card.append(el('div', { class: 'favorite-item' }, [el('div', {}, [el('strong', { text: item.text }), el('small', { text: [item.title, item.page ? `第 ${item.page} 页` : '', item.context && item.context !== item.text ? item.context : ''].filter(Boolean).join(' · ') })]), actions]));
    }); host.append(card);
  }
  function exportProgress() {
    const data = { format: 'high-english-study-progress-v1', courseVersion: study.courseVersion, exported: new Date().toISOString(), favorites: state.favorites, completed: state.completed, practiced: state.practiced, lesson: state.lesson, lessonAnswered: state.lessonAnswered, lessonResponses: state.lessonResponses };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const link = el('a', { href: url, download: '高英教资-学习记录.json' }); link.click(); setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  function renderTimer() {
    const host = clear($('#view-timer'));
    host.append(heading('用真实时长练习，按题本要求完成', '模拟计时', '计时器不会替你判断是否合格。练完回看：有没有落实题本要求、活动能否执行、英语是否清楚、知识有没有讲错。'));
    const card = el('div', { class: 'card timer-card' });
    card.append(el('div', { class: 'timer-presets' }, presets.map((preset, index) => button(`${preset.name} ${preset.minutes}′`, () => selectPreset(index), index === state.timer.preset ? 'active' : ''))));
    card.append(el('div', { id: 'clock-label', class: 'clock-label' }), el('div', { id: 'clock-display', class: 'clock-display', role: 'timer', 'aria-live': 'off' }), el('div', { class: 'timer-controls' }, [button('开始计时', toggleTimer, 'primary-button'), button('重置', resetTimer)]), el('p', { id: 'timer-hint', class: 'timer-hint' }));
    card.querySelector('.primary-button').id = 'timer-toggle';
    const notes = el('div', { class: 'timer-notes' });
    notes.append(el('div', { class: 'card aside-card' }, [el('h3', { text: '一次完整模拟' }), el('ol', { class: 'timer-checks' }, [el('li', { text: '使用第5天已配好的 Cloning、Paris、意群三张题卡，按次序模拟。' }), el('li', { text: '按要求写简案，安排活动和板书。' }), el('li', { text: '10 分钟试讲，可用手机录像。' }), el('li', { text: '用评分项目复盘，只改最影响表现的 2 个问题。' })])]));
    const checks = Array.isArray(study.reviewChecklist) && study.reviewChecklist.length ? study.reviewChecklist : ['题本要求的朗读、教学环节和板书是否落实？', '提问后有没有合理等待、回应和反馈？', '语言知识与答案有没有硬伤？', '是否留出总结和作业安排的时间？'];
    notes.append(el('div', { class: 'card aside-card' }, [el('h3', { text: '别漏掉这些检查' }), el('ul', { class: 'timer-checks' }, checks.map(text => el('li', { text }))), el('p', { text: '备课不计入通常约 20 分钟的面试环节。现场若有调整，听考官指令。' })]));
    host.append(el('div', { class: 'timer-grid' }, [card, notes])); updateTimer();
  }
  function selectPreset(index) {
    if (state.timer.interval) clearInterval(state.timer.interval);
    state.timer = { preset: index, seconds: presets[index].minutes * 60, running: false, deadline: 0, interval: null }; renderTimer();
  }
  function toggleTimer() {
    const timer = state.timer;
    if (timer.running) { timer.seconds = Math.max(0, Math.ceil((timer.deadline - Date.now()) / 1000)); timer.running = false; clearInterval(timer.interval); timer.interval = null; }
    else { if (timer.seconds <= 0) timer.seconds = presets[timer.preset].minutes * 60; timer.running = true; timer.deadline = Date.now() + timer.seconds * 1000; timer.interval = setInterval(tickTimer, 250); }
    updateTimer();
  }
  function tickTimer() {
    const timer = state.timer; if (!timer.running) return;
    timer.seconds = Math.max(0, Math.ceil((timer.deadline - Date.now()) / 1000));
    if (timer.seconds <= 0) { timer.running = false; clearInterval(timer.interval); timer.interval = null; }
    updateTimer();
  }
  function resetTimer() { selectPreset(state.timer.preset); }
  function updateTimer() {
    if (!$('#clock-display')) return; const timer = state.timer;
    $('#clock-label').textContent = `${presets[timer.preset].name} · ${presets[timer.preset].minutes} 分钟`;
    $('#clock-display').textContent = `${String(Math.floor(timer.seconds / 60)).padStart(2, '0')}:${String(timer.seconds % 60).padStart(2, '0')}`;
    $('#clock-display').classList.toggle('finished', timer.seconds <= 0);
    $('#timer-toggle').textContent = timer.running ? '暂停计时' : timer.seconds <= 0 ? '再练一次' : '开始计时';
    $('#timer-hint').textContent = timer.seconds <= 0 ? '时间到。停下来复盘这一轮，再决定下一轮只改哪两个问题。' : presets[timer.preset].hint;
  }
  function lessonBlock(title, value) {
    const block = el('section', { class: 'lesson-block' }, [el('h3', { text: title })]);
    if (Array.isArray(value)) value.forEach(item => {
      if (typeof item === 'string') block.append(el('p', { text: item }));
      else { if (item.heading || item.title) block.append(el('h3', { text: item.heading || item.title })); if (item.body || item.text) block.append(el('p', { text: item.body || item.text })); if (Array.isArray(item.items)) block.append(el('ul', {}, item.items.map(text => el('li', { text })))); }
    });
    else block.append(el('p', { text: typeof value === 'string' ? value : JSON.stringify(value || '') }));
    block.querySelectorAll('p').forEach(paragraph => {
      const text = paragraph.textContent || '';
      const letters = (text.match(/[A-Za-z]/g) || []).length;
      const chinese = (text.match(/[\u3400-\u9fff]/gu) || []).length;
      if (letters > 10 && letters > chinese * 5) { paragraph.classList.add('english-detail'); paragraph.tabIndex = 0; paragraph.setAttribute('role', 'button'); paragraph.setAttribute('aria-label', '英语点读：' + englishText(text)); paragraph.addEventListener('click', () => speak(text)); paragraph.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); speak(text); } }); }
    });
    return block;
  }
  function renderCoach() {
    const host = clear($('#view-coach'));
    host.append(heading('先理解，再动手回答', '学习课程', '课程已按五天安排好。一次只展示一节；先作答，提交后核对要点，再点击下一节。中文说明用来理解，英语示范用于开口训练。'));
    const lesson = lessons[state.lesson];
    if (!lesson) { host.append(el('div', { class: 'card empty-state', text: '课程内容尚未载入，请刷新页面。' })); return; }
    const lessonKey = lesson.id || String(state.lesson);
    const response = state.lessonResponses[lessonKey] || {};
    const answered = state.lessonAnswered[lessonKey] === true;
    const hasNext = state.lesson < lessons.length - 1;
    const card = el('article', { class: 'card coach-card' });
    card.append(el('div', { class: 'lesson-count', text: `第 ${state.lesson + 1} / ${lessons.length} 小节` }), el('h2', { text: lesson.title }));
    card.append(el('p', { class: 'lesson-goal', text: `本节你将学会：${lesson.takeaway || lesson.goal || lesson.summary || String(lesson.core || '理解一个知识点，并独立完成本节问题。').split(/[。！？]/u)[0]}` }));
    if (lesson.sourceExcerpt) card.append(el('div', {class:'source-excerpt'}, [el('span', {class:'eyebrow',text:'先看这段材料'}), el('p', {text:lesson.sourceExcerpt})]));
    card.append(lessonBlock('【本节核心概念】', lesson.core || ''), lessonBlock('【重要等级评定】', lesson.importance || ''), lessonBlock('【考试怎么考】', lesson.exam || ''), lessonBlock('【详细知识拆解】', lesson.details || []));
    if (lesson.sources || lesson.source) card.append(el('p', { class: 'small muted', text: `材料依据：${Array.isArray(lesson.sources) ? lesson.sources.join('；') : lesson.source || lesson.sources}` }));
    if (Array.isArray(lesson.englishPractice) && lesson.englishPractice.length) {
      const speed = el('select', { 'aria-label': '本节英语语速' });
      for (const [value,label] of [[.65,'0.65 慢速'],[.8,'0.8 跟读'],[1,'1.0 正常'],[1.1,'1.1 稍快']]) speed.append(el('option', {value,text:label}));
      speed.value = String(state.rate); speed.addEventListener('change', () => { state.rate = Number(speed.value); $('#rate-select').value = speed.value; persist(); stopSpeech(false); });
      const practice = el('section', { class: 'lesson-english' }, [el('div', {class:'section-line'}, [el('h3', { text: '本节英语开口练习' }), el('label', {class:'small'}, ['语速 ',speed])])]);
      lesson.englishPractice.forEach(item => practice.append(el('div', { class: 'lesson-english-item' }, [button(item.en, () => item.audio ? playPhrase(item) : speak(item.en), 'english-practice-button'), item.zh ? el('p', { text: item.zh }) : null, item.tip ? el('p', { class: 'small muted', text: item.tip }) : null])));
      card.append(practice);
    }
    if (Array.isArray(lesson.materials) && lesson.materials.length) {
      const materials = el('details', {class:'lesson-materials'}, [el('summary', {text:'本节原文对照（讲解已在上方）'})]);
      lesson.materials.forEach(item => {
        const block = lessonBlock(item.title || '原文', item.text || item.body || '');
        if (item.audio) block.prepend(button('听这段英语原文', () => playPhrase({en:item.text || item.body || '',audio:item.audio}), 'quiet-button'));
        materials.append(block);
      });
      card.append(materials);
    }
    const quiz = el('div', { class: 'quiz' });
    const answer = el('div', { class: 'answer' }, [el('h3', { text: '核对要点' }), el('p', { text: lesson.answer || lesson.explanation || '' })]);
    answer.hidden = !answered;
    const next = button(hasNext ? '下一节 →' : '本组课程已完成', () => {
      if (!state.lessonAnswered[lessonKey] || !hasNext) return;
      state.lesson++; persist(); renderCoach(); $('#view-coach').scrollIntoView({ block: 'start' });
    }, 'primary-button');
    next.disabled = !answered || !hasNext;
    const feedback = el('p', { class: 'quiz-feedback', role: 'status', text: answered ? '本节已作答，可以核对要点后继续。' : '' });
    const options = Array.isArray(lesson.options) ? lesson.options : [];
    let selectedChoice = typeof response.choice === 'string' ? response.choice : '';
    quiz.append(el('span', { class: 'eyebrow', text: '即时互动 · 先自己答' }), el('p', { text: lesson.question || '用自己的话说说，这一节你最需要练习的是什么？' }));
    if (options.length) {
      const fieldset = el('fieldset', { class: 'quiz-options' });
      fieldset.append(el('legend', { class: 'small', text: '选择你的答案' }));
      options.forEach((option, index) => {
        const id = String(option.id ?? index);
        const input = el('input', { type: 'radio', name: `lesson-${lessonKey}`, value: id, checked: selectedChoice === id, 'aria-label': option.text || id });
        input.addEventListener('change', () => {
          selectedChoice = id;
          state.lessonResponses[lessonKey] = { ...(state.lessonResponses[lessonKey] || {}), choice: id };
          persist();
        });
        fieldset.append(el('label', { class: 'quiz-option' }, [input, el('span', { text: option.text || id })]));
      });
      quiz.append(fieldset);
    }
    const draft = el('textarea', { 'aria-label': '写下你的回答或理由', placeholder: options.length ? '可在这里补充理由或记下不确定的地方。' : '先口头回答，或在这里写下要点。' });
    draft.value = typeof response.draft === 'string' ? response.draft : '';
    draft.addEventListener('input', () => {
      state.lessonResponses[lessonKey] = { ...(state.lessonResponses[lessonKey] || {}), draft: draft.value };
      persist();
    });
    const submit = button(answered ? '重新核对答案' : '提交答案，查看要点', () => {
      if (options.length && !selectedChoice) { feedback.textContent = '先选一个答案，再提交。'; return; }
      const correct = lesson.correctAnswer === undefined ? null : selectedChoice === String(lesson.correctAnswer);
      state.lessonAnswered[lessonKey] = true;
      state.lessonResponses[lessonKey] = { ...(state.lessonResponses[lessonKey] || {}), choice: selectedChoice, draft: draft.value, correct, submittedAt: new Date().toISOString() };
      for (let di = 0; di < days.length; di++) {
        (days[di].blocks || []).forEach((block, bi) => {
          if (Array.isArray(block.lessonIds) && block.lessonIds.length && block.lessonIds.every(id => state.lessonAnswered[id] === true)) state.completed[`${di}-${bi}`] = true;
        });
      }
      persist(); renderRoute(); answer.hidden = false; next.disabled = !hasNext;
      feedback.textContent = correct === true ? '选对了。再核对理由，下一节已解锁。' : correct === false ? '这一题需要修正。先看要点，再决定是否继续。' : '已记录本节回答。核对要点后，下一节已解锁。';
      submit.textContent = '重新核对答案';
    }, 'primary-button');
    quiz.append(draft, submit, feedback, answer); card.append(quiz);
    const prev = button('← 回顾上一节', () => { state.lesson--; persist(); renderCoach(); $('#view-coach').scrollIntoView({ block: 'start' }); }); prev.disabled = state.lesson <= 0;
    card.append(el('div', { class: 'lesson-navigation' }, [prev, el('span', { class: 'muted', text: answered ? '点击后再继续，不会自动跳节。' : '作答后解锁下一节。' }), next]));
    host.append(card);
    host.append(el('p', { class: 'small muted', style: 'text-align:center;margin-top:20px', text: '回答、所学位置与收藏保存在当前设备；换设备可在英语跟读页导出、导入学习记录。' }));
  }
  $$('.nav-item').forEach(node => node.addEventListener('click', () => setView(node.dataset.view)));
  $('.brand').addEventListener('click', event => { event.preventDefault(); setView('route'); });
  $('#help-toggle').addEventListener('click', () => { $('#help-panel').hidden = !$('#help-panel').hidden; });
  $('#file-search').addEventListener('input', renderFileList);
  $('#group-filter').addEventListener('change', renderFileList);
  $('#priority-filter').addEventListener('change', renderFileList);
  [...new Set(documents.map(doc => doc.group).filter(Boolean))].forEach(group => $('#group-filter').append(el('option', { value: group, text: group })));
  $('#prev-page').addEventListener('click', () => movePage(-1)); $('#next-page').addEventListener('click', () => movePage(1));
  $('#page-input').addEventListener('change', event => movePage(event.target.value, true));
  $('#mark-page').addEventListener('click', () => { const doc = selectedDocument(); if (!doc) return; const id = `${doc.id}-${pageNumber(doc)}`; state.practiced[id] = !state.practiced[id]; persist(); updateMarkedPage(); });
  function setMode(mode) { state.mode = mode; $('#sentence-mode').classList.toggle('selected', mode === 'sentence'); $('#word-mode').classList.toggle('selected', mode === 'word'); $('#sentence-mode').setAttribute('aria-pressed', String(mode === 'sentence')); $('#word-mode').setAttribute('aria-pressed', String(mode === 'word')); $('#page-body').classList.toggle('word-mode', mode === 'word'); status(mode === 'word' ? '已切换单词点读：点击英文单词听音。' : '已切换整句点读：点击英文句子听音。'); }
  $('#sentence-mode').addEventListener('click', () => setMode('sentence')); $('#word-mode').addEventListener('click', () => setMode('word'));
  state.language = 'en';
  $('#language-select').value = 'en';
  $('#word-mode').disabled = false;
  $('#language-select').addEventListener('change', event => {
    stopSpeech(false); state.language = 'en'; state.mode = 'sentence'; state.selection = null;
    $('#language-select').value = 'en'; $('#word-mode').disabled = false; loadVoices(); renderPage(); setMode('sentence'); persist();
  });
  $('#rate-select').value = String(state.rate); $('#rate-select').addEventListener('change', event => { state.rate = Number(event.target.value); persist(); stopSpeech(false); status('语速已更新，点击句子重新听。'); });
  $('#voice-select').addEventListener('change', event => { state.voiceByLanguage[state.language] = event.target.value; state.voiceChoiceByLanguage[state.language] = true; persist(); stopSpeech(false); status('声音已更新，点击句子试听。'); });
  $('#speech-stop').addEventListener('click', () => stopSpeech());
  function togglePause() {
    if (state.audio) {
      if (state.audio.paused) { state.audio.play().catch(() => status('音频未能恢复，请重新点「听一句」。', true)); $('#speech-pause').textContent = '暂停'; $('#global-pause').textContent = '暂停'; status('继续播放本地示范音频。'); }
      else { state.audio.pause(); $('#speech-pause').textContent = '继续'; $('#global-pause').textContent = '继续'; status('本地音频已暂停，点「继续」恢复。'); }
      return;
    }
    if (!('speechSynthesis' in window)) return;
    if (window.speechSynthesis.paused) { window.speechSynthesis.resume(); $('#speech-pause').textContent = '暂停'; $('#global-pause').textContent = '暂停'; status('继续朗读。'); }
    else if (window.speechSynthesis.speaking) { window.speechSynthesis.pause(); $('#speech-pause').textContent = '继续'; $('#global-pause').textContent = '继续'; status('已暂停，点「继续」恢复。'); }
    else status('当前没有正在播放的内容，先点击一句英文。');
  }
  $('#speech-pause').addEventListener('click', togglePause);
  $('#global-pause').addEventListener('click', togglePause);
  $('#global-stop').addEventListener('click', () => stopSpeech());
  $('#page-speak').addEventListener('click', speakPage);
  $('#selection-repeat').addEventListener('click', () => { if (state.selection) speak(state.selection.text); });
  $('#selection-save').addEventListener('click', () => addFavorite(state.selection));
  if ('speechSynthesis' in window) window.speechSynthesis.addEventListener('voiceschanged', loadVoices);
  window.addEventListener('hashchange', () => setView(location.hash.slice(1)));
  window.addEventListener('beforeunload', () => { persist(); if ('speechSynthesis' in window) window.speechSynthesis.cancel(); });
  renderRoute(); renderFileList(); renderTimer(); renderCoach();
  if (documents.length) {
    const previous = documents.find(doc => doc.id === state.documentId);
    const first = previous || documents.find(doc => /高中英语教师资格证面试练习题/.test(doc.title)) || documents.find(doc => doc.priority === '先练') || documents[0];
    if (!previous && /高中英语教师资格证面试练习题/.test(first.title) && !state.pages[first.id]) state.pages[first.id] = 2;
    selectDocument(first.id);
  }
  loadVoices(); setMode('sentence'); setView(location.hash.slice(1) || 'route'); initializeOffline();
})();
