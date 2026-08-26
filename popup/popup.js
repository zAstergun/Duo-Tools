const widgetToggle = document.getElementById('widgetToggle');
const btnCafe = document.getElementById('btnCafe');

let currentLang = 'pt-BR';

function applyLanguage(lang, saveToStorage = true) {
  currentLang = lang;
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const key = el.getAttribute('data-i18n');
    if (i18n[lang] && i18n[lang][key]) {
      el.textContent = i18n[lang][key];
    }
  });

  document.querySelectorAll('[data-i18n-title]').forEach(el => {
    const key = el.getAttribute('data-i18n-title');
    if (i18n[lang] && i18n[lang][key]) {
      el.title = i18n[lang][key];
    }
  });
  
  // Atualiza as flags no cabeçalho
  document.querySelectorAll('.lang-flag').forEach(flag => {
    if (flag.getAttribute('data-lang') === lang) {
      flag.classList.add('active');
    } else {
      flag.classList.remove('active');
    }
  });

  // Salva no storage para lembrar a escolha
  if (saveToStorage) {
    chrome.storage.sync.set({ widgetLang: lang });
  }
}

document.querySelectorAll('.lang-flag').forEach(flag => {
  flag.addEventListener('click', () => {
    applyLanguage(flag.getAttribute('data-lang'));
  });
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && changes.widgetLang) {
    if (changes.widgetLang.newValue !== currentLang) {
      applyLanguage(changes.widgetLang.newValue, false);
    }
  }
});

async function init() {
  const s = await chrome.storage.sync.get(['widgetEnabled', 'widgetLang']);
  
  if (s.widgetLang) {
    applyLanguage(s.widgetLang, false);
  } else {
    applyLanguage('pt-BR', false);
  }

  widgetToggle.checked = s.widgetEnabled !== undefined ? s.widgetEnabled : true;
}

widgetToggle.addEventListener('change', async () => {
  const enabled = widgetToggle.checked;
  await chrome.storage.sync.set({ widgetEnabled: enabled });
  
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs.length > 0 && tabs[0].id) {
      chrome.tabs.sendMessage(tabs[0].id, { action: 'toggle_widget_visibility', enabled }, () => {
        void chrome.runtime.lastError;
      });
    }
  });
});

btnCafe.addEventListener('click', () => {
  window.open('https://donate.asterdev.me/', '_blank');
});

const btnRefresh = document.getElementById('btnRefresh');
if (btnRefresh) {
  btnRefresh.addEventListener('click', () => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs.length > 0) chrome.tabs.reload(tabs[0].id, { bypassCache: true });
    });
  });
}

// ─── Reportar Erro ────────────────────────────────────────────
const btnReportError = document.getElementById('btnReportError');
const mainSettings = document.getElementById('mainSettings');
const reportContainer = document.getElementById('reportContainer');
const reportTextarea = document.getElementById('reportTextarea');
const btnCopyReport = document.getElementById('btnCopyReport');
const btnExportReport = document.getElementById('btnExportReport');
const btnCloseReport = document.getElementById('btnCloseReport');
const reportFeedback = document.getElementById('reportFeedback');

let currentReportData = '';

if (btnReportError && reportContainer) {
  btnReportError.addEventListener('click', async () => {
    try {
      const response = await chrome.runtime.sendMessage({ action: 'get_error_log' });
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const currentUrl = tabs?.[0]?.url || 'N/A';

      const errorLog = response?.errorLog || [];

      // Gera resumo diagnóstico para facilitar a análise
      const diagnosticSummary = {
        totalEntries: errorLog.length,
        errorCount: errorLog.filter(e => e.level === 'error').length,
        warnCount: errorLog.filter(e => e.level === 'warn').length,
        infoCount: errorLog.filter(e => e.level === 'info').length,
        blameEvents: errorLog.filter(e => e.context === 'solver_blame_feedback').length,
        fiberFailures: errorLog.filter(e => e.context === 'solver_fiber' && e.level === 'error').length,
        solverErrors: errorLog.filter(e => e.context?.startsWith('solver_') && e.level === 'error').length,
        heartsDetected: errorLog.filter(e => e.context === 'solver_hearts').length,
        contextBreakdown: {}
      };

      // Agrupa entradas por contexto
      errorLog.forEach(e => {
        const ctx = e.context || 'unknown';
        if (!diagnosticSummary.contextBreakdown[ctx]) {
          diagnosticSummary.contextBreakdown[ctx] = { count: 0, errors: 0, warns: 0 };
        }
        diagnosticSummary.contextBreakdown[ctx].count++;
        if (e.level === 'error') diagnosticSummary.contextBreakdown[ctx].errors++;
        if (e.level === 'warn') diagnosticSummary.contextBreakdown[ctx].warns++;
      });

      // Extrai últimas ações do solver (últimos 20 logs de contexto solver_*)
      const recentSolverActions = errorLog
        .filter(e => e.context?.startsWith('solver_'))
        .slice(-20)
        .map(e => ({
          time: e.timestamp,
          level: e.level,
          context: e.context,
          message: e.message?.substring(0, 80),
          extraData: e.extraData
        }));

      const report = {
        extensionVersion: response?.extensionVersion || 'unknown',
        currentUrl: currentUrl,
        timestamp: new Date().toISOString(),
        userAgent: navigator.userAgent,
        diagnosticSummary,
        recentSolverActions,
        errors: errorLog
      };

      currentReportData = JSON.stringify(report, null, 2);
      if (reportTextarea) reportTextarea.value = currentReportData;
      
      if (mainSettings) mainSettings.style.display = 'none';
      btnReportError.style.display = 'none';
      reportContainer.style.display = 'flex';
    } catch (err) {
      console.warn('[Duo Tools] Erro ao buscar log:', err);
    }
  });
}

if (btnCloseReport) {
  btnCloseReport.addEventListener('click', () => {
    if (mainSettings) mainSettings.style.display = 'flex';
    if (btnReportError) btnReportError.style.display = 'flex';
    if (reportContainer) reportContainer.style.display = 'none';
  });
}

if (btnCopyReport && reportFeedback) {
  btnCopyReport.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(currentReportData);
      reportFeedback.textContent = (i18n[currentLang] && i18n[currentLang]['report_copied']) ? i18n[currentLang]['report_copied'] : '✅ Log copiado!';
      reportFeedback.style.color = '#58cc02';
      reportFeedback.style.display = 'block';
      setTimeout(() => { reportFeedback.style.display = 'none'; }, 3000);
    } catch (err) {
      reportFeedback.textContent = (i18n[currentLang] && i18n[currentLang]['report_err_copy']) ? i18n[currentLang]['report_err_copy'] : '❌ Erro ao copiar';
      reportFeedback.style.color = '#ff4b4b';
      reportFeedback.style.display = 'block';
      setTimeout(() => { reportFeedback.style.display = 'none'; }, 3000);
    }
  });
}

if (btnExportReport) {
  btnExportReport.addEventListener('click', () => {
    const text = document.getElementById('reportTextarea').value;
    if (!text) return;
    const blob = new Blob([text], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `duo_tools_error_log.json`;
    a.click();
    URL.revokeObjectURL(url);
  });
}

document.getElementById('btnClearLog').addEventListener('click', () => {
  chrome.runtime.sendMessage({ action: 'clear_error_log' }, () => {
    document.getElementById('reportTextarea').value = '[]';
  });
});

init();
