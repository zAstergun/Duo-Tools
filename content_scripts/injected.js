// injected.js — Duo Tools
// Removidos: verificações de isPaid/isTrialActive — tudo liberado no Duo Tools
// Mantidos: toda a lógica de resolução de desafios, HUDs de skill, hotkeys
//
// Este arquivo roda no MUNDO DA PÁGINA (injetado como <script type="module">
// pelo content-script.js), por isso tem acesso aos internals do React do Duolingo.

// ─── Guard de injeção única ─────────────────────────────────
// Impede que múltiplas instâncias do injected.js rodem concorrentemente
// (pode acontecer em navegações SPA rápidas ou reinjeção pelo content-script).
if (window.__DUO_TOOLS_INJECTED__) {
    console.log("[Duo Tools] injected.js já carregado, ignorando reinjeção.");
    // Módulo ES não pode usar early-return no top-level, mas podemos
    // impedir a execução do restante do código com um throw controlado.
    throw new Error('[Duo Tools] Reinjeção impedida (normal)');
}
window.__DUO_TOOLS_INJECTED__ = true;

import ReactUtils from "./ReactUtils.js"
import DuolingoSkill from "./DuolingoSkill.js"
import DuolingoChallenge from "./DuolingoChallenge.js"
import { findBestChessMove } from "./ChessEngine.js"

const DEBUG = false;

const NON_LESSON_TYPES = ["chest", "checkpoint", "section_review", "trophy", "review"];

window.ru = new ReactUtils();

// Re-habilita console.log via iframe
const frame = document.createElement('iframe');
frame.style.display = "none";
(document.body || document.documentElement).appendChild(frame);

if (DEBUG) {
    const frameConsole = frame.contentWindow.console.log;
    window.log = (...args) => {
        frameConsole(...args);
        const msg = args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ');
        window.logError('info_log', msg, undefined, 'info');
    };
} else {
    window.log = (...args) => {
        const msg = args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ');
        window.logError('info_log', msg, undefined, 'info');
    };
}

window.logError = (context, msg, stack, level = 'error') => {
    const event = document.createEvent('CustomEvent');
    event.initCustomEvent('duo_tools_log_error', true, true, { data: { context, msg, stack, level } });
    document.dispatchEvent(event);
};

// ─── Telemetria Diagnóstica Estruturada ──────────────────────
// Envia logs ricos com metadados estruturados em extraData para o buffer de telemetria.
// Uso: window.logDiagnostic('solver_challenge', 'Resolvendo translate', { challengeType: 'translate', ... })
window.logDiagnostic = (context, msg, extraData = {}, level = 'info') => {
    const event = document.createEvent('CustomEvent');
    event.initCustomEvent('duo_tools_log_error', true, true, {
        data: {
            context,
            msg: String(msg),
            level,
            extraData: typeof extraData === 'object' ? extraData : {}
        }
    });
    document.dispatchEvent(event);
};

window.log("[Duo Tools] injected.js carregado!");

// Rastreia mudanças de idioma, URL e re-renders da árvore do mapa (ex: troca de curso)
let previous_url = null;
let currentObservedSkillPath = null;
setInterval(() => {
    if (!isAutomationEnabled || !the_extension_id || !tier_img_url || !legendary_img_url) return;

    const current_url = document.location.href;
    const currentSkillPath = document.querySelector('[data-test="skill-path"]');
    
    // Se mudou de URL ou se o elemento do skill path mudou (ex: o usuário trocou de idioma/curso)
    if (previous_url !== current_url || (currentSkillPath && currentSkillPath !== currentObservedSkillPath) || (currentObservedSkillPath && !document.contains(currentObservedSkillPath))) {
        previous_url = current_url;
        currentObservedSkillPath = currentSkillPath;
        window.log("[Duo Tools] Mudança de curso, URL ou re-render do mapa detectado. Reinjetando botões!");
        inject_skill_buttons();
        return;
    }

    // Auto-recuperação: se por qualquer re-render silencioso do React os botões desaparecerem
    if (currentSkillPath && isSkillButtonsInjected) {
        const anyActiveButton = currentSkillPath.querySelector('.skill-btn-container');
        if (!anyActiveButton) {
            const anyUnlockedUnit = Array.from(currentSkillPath.querySelectorAll('[data-test*="skill-path-unit"]')).some(unit => {
                const level = window.ru?.ReactFiber(unit)?.child?.memoizedProps?.level;
                return level && level.state !== "locked" && level.type !== "chest";
            });
            if (anyUnlockedUnit) {
                window.log("[Duo Tools] Botões foram limpos da tela após transição de idioma. Reinjetando automaticamente!");
                inject_skill_buttons();
            }
        }
    }
}, 400);

let stylesheet_loaded = false;
let the_extension_id = null;
// No Duo Tools: isPaidOrTrial é sempre true (sem paywall)
let isPaidOrTrial = true;
let isAutomationEnabled = false;
let isSkillButtonsInjected = false;
let currentObserver = null;
let pendingInjectionInterval = null;
let tier_img_url = null;
let legendary_img_url = null;

window.auto_seq_config = { enabled: false, target: 3, legendary: false };
window.auto_seq_state = { isRunning: false, current: 0, target: 3, legendary: false, statusText: "" };

function updateAutoSeqState(updates) {
    Object.assign(window.auto_seq_state, updates);
    window.postMessage({ source: 'duo-tools-seq-progress', autoSeqState: window.auto_seq_state, autoSeqConfig: window.auto_seq_config }, '*');
}

// ─── Tipos de nó de áudio/escuta (DuoRadio) ─────────────────────
const AUDIO_NODE_TYPES = ['duo_radio', 'audio', 'listen', 'podcast', 'radio', 'duoradio'];

function getNodeLessonType(metaType) {
    if (metaType === 'story') return 'story';
    if (metaType === 'chess_match') return 'chess_match';
    if (AUDIO_NODE_TYPES.includes(metaType?.toLowerCase?.())) return 'audio';
    return 'lesson';
}

// ─── Leitura de metadados do React Fiber (nível de módulo) ───────
// Extraída do closure de inject_skill_buttons para uso compartilhado
// com scheduleNextLessonInSequence e outros consumidores.
function getSkillMetadata(skill_node) {
    const fiber = window.ru.ReactFiber(skill_node);
    if (!fiber) return null;
    // Path primário (nós tradicionais)
    let meta = fiber?.child?.memoizedProps?.level;
    if (meta) return meta;
    // Fallback 1: path direto
    meta = fiber?.memoizedProps?.level;
    if (meta) return meta;
    // Fallback 2: path mais profundo (duo_radio pode ter nível extra de nesting)
    meta = fiber?.child?.child?.memoizedProps?.level;
    if (meta) return meta;

    // Fallback 3: busca profunda na direção child (até 5 níveis)
    function findLevelInChildren(node, depth) {
        if (!node || depth > 5) return null;
        if (node.memoizedProps?.level) return node.memoizedProps.level;
        // Tenta child e sibling no mesmo nível
        return findLevelInChildren(node.child, depth + 1)
            || findLevelInChildren(node.sibling, depth + 1);
    }
    meta = findLevelInChildren(fiber, 0);
    if (meta) return meta;

    // Fallback 4: busca na direção return (até 10 níveis)
    let cursor = fiber;
    for (let i = 0; i < 10 && cursor; i++) {
        if (cursor.memoizedProps?.level) return cursor.memoizedProps.level;
        cursor = cursor.return;
    }

    // Fallback 5: busca via sibling direto (nós irmãos em layouts grid)
    if (fiber.sibling?.memoizedProps?.level) return fiber.sibling.memoizedProps.level;
    if (fiber.sibling?.child?.memoizedProps?.level) return fiber.sibling.child.memoizedProps.level;

    // Nada encontrado — log para telemetria
    const dataTest = skill_node.getAttribute?.('data-test') || '';
    const tagInfo = skill_node.tagName || '';
    if (dataTest || tagInfo) {
        window.log(`[Duo Tools] Nó sem metadados React: data-test="${dataTest}" tag=${tagInfo}`);
    }
    return null;
}

// Loop contínuo da Sequência Automática quando o usuário entra ou está em uma lição
setInterval(() => {
    const currentUrl = document.location.href;
    const isLessonUrl = currentUrl.includes('/lesson') || currentUrl.includes('/practice') || currentUrl.includes('/story') || currentUrl.includes('/legendary') || currentUrl.includes('/unit-test') || currentUrl.includes('/checkpoint') || currentUrl.includes('/placement');
    
    if (isLessonUrl && window.auto_seq_config.enabled) {
        if (!window.auto_seq_state.isRunning) {
            let initialCurrent = window.auto_seq_state.current || 0;
            const currentTarget = window.auto_seq_config.target || window.auto_seq_state.target || 3;
            if (window.auto_seq_state.completed || (!window.auto_seq_config.finishSection && initialCurrent >= currentTarget)) {
                initialCurrent = 0;
            }
            const stText = window.auto_seq_config.finishSection ? `⚡ Solucionando até o fim da seção (${initialCurrent + 1}ª)...` : `⚡ Solucionando lição ${initialCurrent + 1}/${currentTarget}...`;
            const stKey = window.auto_seq_config.finishSection ? "seq_stat_solving_section" : "seq_stat_solving";
            const stArgs = window.auto_seq_config.finishSection ? [initialCurrent + 1] : [initialCurrent + 1, currentTarget];
            updateAutoSeqState({ isRunning: true, current: initialCurrent, target: currentTarget, legendary: !!window.auto_seq_config.legendary, finishSection: !!window.auto_seq_config.finishSection, completed: false, statusText: stText, statusKey: stKey, statusArgs: stArgs, statusType: "" });
        }
        
        if (window.ds?.state_machine) return; // DuolingoSkill já está gerenciando esta lição
        if (window.autolingo?.solving || window.autolingo?.active_click_next) return;
        const challenge = new DuolingoChallenge();
        if (challenge.is_already_graded()) {
            challenge.click_next();
            return;
        }
        if (challenge.proactive_speech_skip()) {
            challenge.click_next();
            return;
        }
        if (challenge.solve_story()) return;
        if (!challenge.challenge_internals) {
            if (challenge.has_dom_pairs()) {
                challenge.solve_pairs().then(() => {
                    challenge.click_next();
                });
                return;
            }
            challenge.click_next();
            return;
        }
        // Pula exercícios de fala pelo tipo do challenge (quando o botão ainda não apareceu no DOM)
        const ct = window.autolingo?.challenge_type || '';
        if (ct && (ct.toLowerCase().includes('speak') || ct.toLowerCase().includes('speech'))) {
            challenge.skip_speak();
            challenge.click_next();
            return;
        }
        challenge.solve().then(() => {
            challenge.click_next();
            window.autolingo.solving = false;
        }).catch(error => {
            if (window.logError) window.logError('challenge_solver', error?.message || String(error), error?.stack);
            if (window.autolingo) window.autolingo.solving = false;
        });
    }
}, 600);

// Injeta stylesheet, registra event listeners de resolve
const inject = (extension_id) => {
    the_extension_id = extension_id;

    let stylesheet = document.createElement("LINK");
    stylesheet.setAttribute("rel", "stylesheet")
    stylesheet.setAttribute("type", "text/css")
    stylesheet.setAttribute("href", `${the_extension_id}/content_scripts/main.css`)
    ;(document.head || document.documentElement).appendChild(stylesheet);
    stylesheet.onload = () => {
        stylesheet_loaded = true;
    }

    // Listener: resolver exercício (acionado pelo popup via "Resolver")
    document.addEventListener("solve_challenge", () => {
        if (window.ds?.state_machine) return; // DuolingoSkill já está gerenciando esta lição
        if (window.autolingo?.solving || window.autolingo?.active_click_next) return;
        const challenge = new DuolingoChallenge();
        if (challenge.is_already_graded()) {
            challenge.click_next();
            return;
        }
        
        if (challenge.solve_story()) return;

        // Verifica se é exercício de fala antes de tentar resolver
        if (challenge.proactive_speech_skip()) {
            // Exercício de fala pulado: não tenta resolver, não avança (ação manual)
            return;
        }

        if (!challenge.challenge_internals) {
            if (challenge.has_dom_pairs()) {
                challenge.solve_pairs();
            }
            return; // Aguarda carregar
        }
        
        challenge.solve().then(() => {
            window.autolingo.solving = false;
        }).catch(error => {
            console.error(error);
            if (window.logError) window.logError('challenge_solver_manual', error?.message || String(error), error?.stack);
            if (window.autolingo) window.autolingo.solving = false;
        });
    });

    // Listener: resolver e pular (acionado pelo popup via "Resolver e pular")
    document.addEventListener("solve_skip_challenge", () => {
        if (window.ds?.state_machine) return; // DuolingoSkill já está gerenciando esta lição
        if (window.autolingo?.solving || window.autolingo?.active_click_next) return;
        const challenge = new DuolingoChallenge();
        if (challenge.is_already_graded()) {
            challenge.click_next();
            return;
        }

        if (challenge.solve_story()) return;

        if (!challenge.challenge_internals) {
            if (challenge.has_dom_pairs()) {
                challenge.solve_pairs().then(() => {
                    challenge.click_next();
                });
                return;
            }
            // Provavelmente estamos em uma tela de intervalo/splash (ex: tela de titãs) ou final de história
            challenge.click_next();
            return;
        }

        if (challenge.is_already_graded()) {
            challenge.click_next();
            return;
        }
        
        challenge.solve().then(() => {
            challenge.click_next();
            window.autolingo.solving = false;
        }).catch(error => {
            console.error(error);
            if (window.autolingo) window.autolingo.solving = false;
        });
    });
}

const inject_skill_buttons = () => {
    // No Duo Tools: sempre liberado (isPaidOrTrial = true)
    if (!isAutomationEnabled) return;
    if (!the_extension_id) return;
    if (!tier_img_url || !legendary_img_url) return; // aguarda os ícones chegarem
    
    remove_skill_buttons();
    
    if (pendingInjectionInterval) {
        clearInterval(pendingInjectionInterval);
        pendingInjectionInterval = null;
    }
    
    pendingInjectionInterval = setInterval(() => {
        if (stylesheet_loaded && the_extension_id) {
            const targetNode = document.querySelector('[data-test="skill-path"]');
            if (!targetNode) return;

            clearInterval(pendingInjectionInterval);
            pendingInjectionInterval = null;

            set_hotkeys();

            // getSkillMetadata() definida no nível de módulo (acima)
            // para ser acessível tanto aqui quanto em scheduleNextLessonInSequence()

            function processSkillNode(skillNode) {
                const skillNodes = [...skillNode?.querySelector("div")?.children || []];
                
                skillNodes.forEach(skill_node => {
                    const skill_metadata = getSkillMetadata(skill_node);
                    if (!skill_metadata) return;

                    const unlocked = skill_metadata.state !== "locked";
                    const isPassed = skill_metadata.state === "passed" || skill_metadata.state === "legendary";
                    // Exibe exatamente UM botão: se já foi concluído, exibe o lendário; senão, exibe o normal.
                    const shouldShowStartButton = unlocked && !isPassed;
                    const shouldShowLegendaryButton = unlocked && isPassed;
                    const desiredButtonState = !unlocked || NON_LESSON_TYPES.includes(skill_metadata.type)
                        ? "hidden"
                        : `${shouldShowStartButton ? "start" : ""}${shouldShowLegendaryButton ? "legendary" : ""}`;
                    const existingContainer = skill_node.querySelector(".skill-btn-container");

                    if (desiredButtonState === "hidden") {
                        existingContainer?.remove();
                        return;
                    }

                    if (existingContainer?.dataset.buttonState === desiredButtonState) {
                        return;
                    }

                    existingContainer?.remove();

                    if (unlocked && !NON_LESSON_TYPES.includes(skill_metadata.type)) {
                        let autolingo_skill_container = document.createElement("DIV");
                        autolingo_skill_container.className = "skill-btn-container";
                        autolingo_skill_container.dataset.buttonState = desiredButtonState;
                        skill_node.appendChild(autolingo_skill_container);

                        const lessonType = getNodeLessonType(skill_metadata.type);

                        if (shouldShowStartButton) {
                            let start_autolingo_skill_tooltip = document.createElement("DIV");
                            start_autolingo_skill_tooltip.className = "tooltip";
                            let start_autolingo_skill = document.createElement("IMG");
                            if (tier_img_url) start_autolingo_skill.src = tier_img_url;
                            start_autolingo_skill.className = "start-skill-btn";
                            start_autolingo_skill.onclick = () => {
                                let ds = new DuolingoSkill(skill_node, lessonType);
                                ds.start(null, false);
                            };
                            let start_autolingo_tooltip_text = document.createElement("SPAN");
                            start_autolingo_tooltip_text.innerHTML = `Completar <strong>${skill_metadata.type}</strong> com Duo Tools.`;
                            start_autolingo_tooltip_text.className = "tooltip-text";
                            start_autolingo_skill_tooltip.appendChild(start_autolingo_tooltip_text);
                            start_autolingo_skill_tooltip.appendChild(start_autolingo_skill);
                            autolingo_skill_container.appendChild(start_autolingo_skill_tooltip);
                        }

                        if (shouldShowLegendaryButton) {
                            let final_autolingo_skill_tooltip = document.createElement("DIV");
                            final_autolingo_skill_tooltip.className = "tooltip";
                            let final_autolingo_skill = document.createElement("IMG");
                            if (legendary_img_url) final_autolingo_skill.src = legendary_img_url;
                            final_autolingo_skill.className = "final-skill-btn";
                            final_autolingo_skill.onclick = () => {
                                let ds = new DuolingoSkill(skill_node, lessonType);
                                ds.start('[data-test="legendary-node-button"]', true);
                            };
                            let final_autolingo_tooltip_text = document.createElement("SPAN");
                            final_autolingo_tooltip_text.innerHTML = `Completar <strong>lendário ${skill_metadata.type}</strong> com Duo Tools.`;
                            final_autolingo_tooltip_text.className = "tooltip-text";
                            final_autolingo_skill_tooltip.appendChild(final_autolingo_tooltip_text);
                            final_autolingo_skill_tooltip.appendChild(final_autolingo_skill);
                            autolingo_skill_container.appendChild(final_autolingo_skill_tooltip);
                        }
                    }
                });
            }

            Array.from(targetNode.querySelectorAll('[data-test*="skill-path-unit"]')).forEach(e => {
                processSkillNode(e);
            });

            const processAffectedSkillUnits = (node) => {
                if (!(node instanceof Element)) return;
                const skillPathUnit = node.matches('[data-test*="skill-path-unit"]')
                    ? node
                    : node.closest('[data-test*="skill-path-unit"]');
                if (skillPathUnit) { processSkillNode(skillPathUnit); }
                node.querySelectorAll?.('[data-test*="skill-path-unit"]').forEach(processSkillNode);
            };

            currentObserver = new MutationObserver((mutationsList) => {
                for (const mutation of mutationsList) {
                    if (mutation.type === 'childList') {
                        mutation.addedNodes.forEach(node => {
                            processAffectedSkillUnits(node);
                        });
                    }
                }
            });

            if (targetNode instanceof Node) {
                currentObserver.observe(targetNode, { childList: true, subtree: true });
            }
            currentObservedSkillPath = targetNode;
            isSkillButtonsInjected = true;
        }
    }, 100)
}

const remove_skill_buttons = () => {
    if (currentObserver) { currentObserver.disconnect(); currentObserver = null; }
    if (pendingInjectionInterval) { clearInterval(pendingInjectionInterval); pendingInjectionInterval = null; }
    document.querySelectorAll('.skill-btn-container').forEach(el => el.remove());
    currentObservedSkillPath = null;
    isSkillButtonsInjected = false;
}

let hotkeysSet = false;
const set_hotkeys = () => {
    if (hotkeysSet) return;
    hotkeysSet = true;
    document.addEventListener("keydown", e => {
        // Ctrl+Enter: resolver e pular
        if (e.key === "Enter" && e.ctrlKey) {
            const challenge = new DuolingoChallenge();
            if (challenge.solve_story()) return;
            challenge.solve().then(() => {
                challenge.click_next();
                window.autolingo.solving = false;
            }).catch(error => console.error(error));
        }
        // Alt+Enter: apenas resolver
        if (e.key === "Enter" && e.altKey) {
            const challenge = new DuolingoChallenge();
            if (challenge.solve_story()) return;
            challenge.solve().then(() => {
                window.autolingo.solving = false;
            }).catch(error => console.error(error));
        }
        // Alt+S: pular exercício de fala
        if (e.key === "s" && e.altKey) {
            const challenge = new DuolingoChallenge();
            challenge.skip_speak();
        }
    });
}

// ─── Observador global de modais de fala/escuta ────────────────
// Dispensa automaticamente modais "Não posso falar/ouvir" que aparecem
// ANTES do solver iniciar, independente do ciclo de resolução.
const SPEECH_LISTEN_SELECTORS = [
    '[data-test*="cant-speak"]',
    '[data-test*="cant-listen"]',
    '[data-test="player-skip-speak"]',
    '[data-test="player-skip-listen"]'
];

const SPEECH_LISTEN_TEXTS = [
    // PT
    'não posso falar', 'nao posso falar', 'não posso ouvir', 'nao posso ouvir',
    // EN
    "can't speak", 'cannot speak', "can\u2019t speak", "can't listen", 'cannot listen', "can\u2019t listen",
    // ES
    'no puedo hablar', 'no puedo escuchar',
    // FR
    'ne peux pas parler', 'ne peux pas écouter',
    // DE
    'nicht sprechen', 'nicht hören',
    // IT
    'non posso parlare', 'non posso ascoltare',
    // RU
    'не могу говорить', 'не могу слушать',
    // ZH
    '无法说话', '无法听'
];

function tryDismissSpeechListenModal(root) {
    // 1. Tenta por data-test
    for (const sel of SPEECH_LISTEN_SELECTORS) {
        const btn = (root || document).querySelector(sel);
        if (btn) {
            const target = btn.closest('button, [role="button"], a') || btn;
            window.log('[Duo Tools] Modal de fala/escuta dispensado (data-test):', sel);
            target.removeAttribute('disabled');
            target.click();
            const fiber = window.ru?.ReactFiber(target);
            if (fiber?.memoizedProps?.onClick) {
                try { fiber.memoizedProps.onClick(new MouseEvent('click', { bubbles: true })); } catch(e) {}
            }
            return true;
        }
    }
    // 2. Fallback por texto
    const candidates = Array.from((root || document).querySelectorAll('button, [role="button"]'));
    for (const btn of candidates) {
        const text = btn.textContent?.trim().toLowerCase() || '';
        if (!text || text.length > 60) continue;
        if (SPEECH_LISTEN_TEXTS.some(t => text.includes(t))) {
            const target = btn.closest('button, [role="button"], a') || btn;
            window.log('[Duo Tools] Modal de fala/escuta dispensado (texto):', text);
            target.removeAttribute('disabled');
            target.click();
            const fiber = window.ru?.ReactFiber(target);
            if (fiber?.memoizedProps?.onClick) {
                try { fiber.memoizedProps.onClick(new MouseEvent('click', { bubbles: true })); } catch(e) {}
            }
            return true;
        }
    }
    return false;
}

// Observa inserções no DOM durante lições para dispensar modais instantaneamente
let speechModalObserver = null;
function startSpeechModalObserver() {
    if (speechModalObserver) return;
    speechModalObserver = new MutationObserver((mutations) => {
        for (const mutation of mutations) {
            for (const node of (mutation.addedNodes || [])) {
                if (!(node instanceof Element)) continue;
                tryDismissSpeechListenModal(node);
            }
        }
    });
    const target = document.body || document.documentElement;
    if (target instanceof Node) {
        speechModalObserver.observe(target, { childList: true, subtree: true });
    }
}

// Ativa o observador quando estamos em uma URL de lição
setInterval(() => {
    const currentUrl = document.location.href;
    const isLessonUrl = currentUrl.includes('/lesson') || currentUrl.includes('/practice') || currentUrl.includes('/story') || currentUrl.includes('/legendary') || currentUrl.includes('/unit-test') || currentUrl.includes('/checkpoint') || currentUrl.includes('/placement');
    if (isLessonUrl && !speechModalObserver) {
        startSpeechModalObserver();
    } else if (!isLessonUrl && speechModalObserver) {
        speechModalObserver.disconnect();
        speechModalObserver = null;
    }
}, 1000);

// ─── Event Listeners ─────────────────────────────────────────

document.addEventListener("extension_id", e => {
    const extension_id = `chrome-extension://${e.detail.data}`;
    inject(extension_id);
});

document.addEventListener("set_icon_assets", e => {
    tier_img_url = e.detail.data.tierIconUrl;
    legendary_img_url = e.detail.data.legendaryIconUrl;
    if (isAutomationEnabled) { inject_skill_buttons(); }
});

document.addEventListener("set_initial_state", e => {
    const { isPaid, isTrialActive, isEnabled, delay, autoSeqConfig, autoSeqState, chessMatchConfig } = e.detail.data;
    window.log("[Duo Tools] Estado inicial:", { isPaid, isTrialActive, isEnabled, delay });
    if (autoSeqConfig) window.auto_seq_config = autoSeqConfig;
    if (autoSeqState) window.auto_seq_state = autoSeqState;
    if (chessMatchConfig) {
        window.chess_match_config = { ...window.chess_match_config, ...chessMatchConfig };
    }
    // No Duo Tools: isPaidOrTrial sempre true
    isPaidOrTrial = true;
    isAutomationEnabled = isEnabled;
    window.solver_delay = delay || 500;
    set_hotkeys();
    if (isAutomationEnabled) { inject_skill_buttons(); }
});

document.addEventListener("enable_automation", () => {
    window.log("[Duo Tools] Habilitando automação de lições");
    isAutomationEnabled = true;
    if (!isSkillButtonsInjected) { inject_skill_buttons(); }
});

document.addEventListener("disable_automation", () => {
    window.log("[Duo Tools] Desabilitando automação de lições");
    isAutomationEnabled = false;
    if (isSkillButtonsInjected) { remove_skill_buttons(); }
});

document.addEventListener("set_delay", (e) => {
    window.solver_delay = e.detail.data;
    window.log("[Duo Tools] Delay atualizado:", window.solver_delay);
});

let _stopSolverDebounceTimer = null;
document.addEventListener("stop_solve_skip_challenge", () => {
    // Debounce para evitar cancelamentos repetidos em rajada (transições rápidas de tela)
    if (_stopSolverDebounceTimer) clearTimeout(_stopSolverDebounceTimer);
    _stopSolverDebounceTimer = setTimeout(() => {
        _stopSolverDebounceTimer = null;
        if (window.autolingo) {
            if (window.autolingo.click_next_interval) {
                clearInterval(window.autolingo.click_next_interval);
                window.autolingo.click_next_interval = null;
            }
            window.autolingo.click_next_count = 0;
            window.autolingo.active_click_next = false;
            window.autolingo.solving = false;
            window.log("[Duo Tools] Solver loop cancelado internamente.");
        }
        if (window.ds) {
            window.ds.end();
            window.ds = null;
            window.log("[Duo Tools] Robô do skill path cancelado.");
        }
    }, 300);
});

// ─── Sequência Automática (Auto Sequence) ────────────────────

function scheduleNextLessonInSequence() {
    let attempts = 0;
    const findNextInterval = setInterval(() => {
        if (!window.auto_seq_state.isRunning) {
            clearInterval(findNextInterval);
            return;
        }
        attempts++;
        
        // 1. Fechar eventuais modais de recompensas, continuar ou não obrigado (pós-lição ou baú)
        const overlayClaimBtn = document.querySelector('#overlays [data-test="claim-button"], #overlays [data-test="continue-button"], #overlays [data-test="no-thanks-button"]');
        if (overlayClaimBtn) {
            overlayClaimBtn.click();
            return;
        }
        const claimBtn = document.querySelector('[data-test="claim-button"], [data-test="continue-button"], [data-test="no-thanks-button"]');
        if (claimBtn && !document.querySelector('[data-test="skill-path"]')) {
            claimBtn.click();
            return;
        }

        // 2. Localizar a seção atual do mapa
        const targetNode = document.querySelector('[data-test="skill-path"]');
        if (!targetNode) {
            if (attempts > 25) {
                clearInterval(findNextInterval);
                updateAutoSeqState({ isRunning: false, completed: true, statusText: "🛑 Mapa da seção não encontrado.", statusKey: "seq_stat_err_map", statusArgs: [], statusType: "warning" });
                window.auto_seq_config.enabled = false;
            }
            return;
        }

        // 3. Selecionar todos os nós destravados na seção atual (exceto baús)
        const allPathChildren = Array.from(targetNode.children);
        let unitElements = [];
        for (let child of allPathChildren) {
            const h2 = child.querySelector('h2');
            // Se encontrarmos um divisor de nova seção (ex: "Seção 7" ou "Section 7")
            if (h2 && (h2.innerText.includes('Seção') || h2.innerText.includes('Section')) && /\d+/.test(h2.innerText)) {
                // Se já coletamos alguma unidade da seção atual, paramos por aqui para não invadir a próxima seção.
                if (unitElements.length > 0) {
                    break;
                }
            }
            if (child.tagName === 'SECTION' && child.getAttribute('data-test')?.includes('skill-path-unit')) {
                unitElements.push(child);
            }
        }

        // 3b. Abrir automaticamente baús desbloqueados na seção antes de escolher a próxima lição
        for (const unit of unitElements) {
            const skillNodes = [...(unit?.querySelector("div")?.children || [])];
            for (const skill_node of skillNodes) {
                const meta = getSkillMetadata(skill_node);
                const btn = skill_node.querySelector('button:not([disabled])');
                const isChestMeta = meta && meta.type === "chest" && meta.state !== "locked" && meta.state !== "passed" && meta.state !== "completed" && meta.state !== "gold" && meta.state !== "legendary";
                const aria = btn?.getAttribute('aria-label')?.toLowerCase() || "";
                const isChestAria = btn && (aria.includes('abrir baú') || aria.includes('open chest'));
                if ((isChestMeta || isChestAria) && btn && btn.getAttribute('aria-disabled') !== 'true') {
                    window.log("[Duo Tools] Baú desbloqueado encontrado na sequência! Abrindo automaticamente...");
                    try {
                        const fiber = window.ru?.ReactFiber(btn);
                        if (fiber?.memoizedProps?.onClick) {
                            fiber.memoizedProps.onClick(new MouseEvent('click', { bubbles: true }));
                        } else {
                            btn.click();
                        }
                    } catch (_) {
                        btn.click();
                    }
                    return; // Mantém findNextInterval rodando e aguarda o próximo tick para pegar a lição recém-desbloqueada
                }
            }
        }

        let validNodes = [];
        
        unitElements.forEach(unit => {
            const skillNodes = [...unit?.querySelector("div")?.children || []];
            skillNodes.forEach(skill_node => {
                const skill_metadata = getSkillMetadata(skill_node);
                if (!skill_metadata) return;
                const unlocked = skill_metadata.state !== "locked";
                if (unlocked && !NON_LESSON_TYPES.includes(skill_metadata.type)) {
                    validNodes.push({ node: skill_node, meta: skill_metadata });
                }
            });
        });

        if (validNodes.length === 0) {
            clearInterval(findNextInterval);
            window.auto_seq_config.enabled = false;
            updateAutoSeqState({ isRunning: false, completed: true, statusText: "🛑 Nenhuma lição disponível na seção.", statusKey: "seq_stat_err_empty", statusArgs: [], statusType: "warning" });
            return;
        }

        function checkTitanComplete(nodes) {
            return nodes.every(item => {
                if (getNodeLessonType(item.meta.type) === "audio") return true;
                return item.meta.state === "legendary" || item.meta.state === "locked";
            });
        }

        // 4. Decidir qual o próximo exercício pela preferência (Normal vs Lendário/Titã)
        const preferLegendary = !!(window.auto_seq_config.legendary || window.auto_seq_state.legendary);
        let targetLesson = null;
        let isLegendaryAttempt = false;

        if (preferLegendary) {
            targetLesson = validNodes.find(item =>
                getNodeLessonType(item.meta.type) !== "audio"
                && !item.meta.type?.startsWith("chess_")
                && item.meta.hasLevelReview !== false
                && (item.meta.state === "passed" || item.meta.state === "gold" || item.meta.state === "completed")
                && item.meta.state !== "legendary"
            );
            if (targetLesson) {
                isLegendaryAttempt = true;
            } else {
                targetLesson = validNodes.find(item => item.meta.state !== "legendary" && item.meta.state !== "locked" && item.meta.state !== "passed" && item.meta.state !== "gold" && item.meta.state !== "completed");
                isLegendaryAttempt = false;
                if (!targetLesson) {
                    const supportsLegendary = validNodes.some(item => !item.meta.type?.startsWith("chess_") && item.meta.hasLevelReview !== false);
                    if (!supportsLegendary || checkTitanComplete(validNodes)) {
                        clearInterval(findNextInterval);
                        window.log("[Duo Tools] Todos os nós da seção já são Titã/Lendário ou concluídos!");
                        window.auto_seq_config.enabled = false;
                        updateAutoSeqState({ isRunning: false, completed: true, statusText: "🏆 Toda a seção já é Titã!", statusKey: "seq_stat_section_finished", statusArgs: [], statusType: "success" });
                        return;
                    }
                    targetLesson = validNodes.find(item => getNodeLessonType(item.meta.type) !== "audio" && item.meta.state !== "locked" && item.meta.state !== "legendary");
                }
            }
        } else {
            targetLesson = validNodes.find(item => getNodeLessonType(item.meta.type) !== "audio" && item.meta.state !== "passed" && item.meta.state !== "legendary" && item.meta.state !== "gold" && item.meta.state !== "completed" && item.meta.state !== "locked");
        }

        // 5. Parar se alcançou a última lição possível da seção atual
        if (!targetLesson) {
            clearInterval(findNextInterval);
            window.log("[Duo Tools] Última lição da seção alcançada. Não há mais lições disponíveis na seção atual.");
            const allTitan = checkTitanComplete(validNodes);
            const finishMsg = allTitan
                ? "🏆 Toda a seção já é Titã!"
                : (window.auto_seq_config.finishSection ? "🏆 Toda a seção foi concluída com sucesso!" : "🛑 Fim da seção alcançado! Sequência encerrada.");
            const finishKey = allTitan
                ? "seq_stat_section_finished"
                : (window.auto_seq_config.finishSection ? "seq_stat_section_finished" : "seq_stat_section_end");
            window.auto_seq_config.enabled = false;
            updateAutoSeqState({ isRunning: false, completed: true, statusText: finishMsg, statusKey: finishKey, statusArgs: [], statusType: "success" });
            return;
        }

        // Evita reabrir imediatamente o mesmo nó que acabou de ser concluído enquanto o React ainda sincroniza o state para "passed"
        const lastOpened = window._lastSeqOpenedLesson;
        if (
            targetLesson
            && !isLegendaryAttempt
            && lastOpened?.fromCompletion
            && lastOpened.id
            && targetLesson.meta?.id === lastOpened.id
            && targetLesson.meta?.state === "active"
            && (Date.now() - (lastOpened.completedAt || 0) < 6000)
        ) {
            return;
        }

        clearInterval(findNextInterval);

        // 6. Clicar e iniciar a próxima lição
        window._lastSeqOpenedLesson = { id: targetLesson.meta?.id || null, at: Date.now(), fromCompletion: false };
        window.log(`[Duo Tools] Abrindo lição em sequência (${isLegendaryAttempt ? "Titã" : "Normal"}): ${targetLesson.meta?.id || targetLesson.meta?.type}`);
        const progressText = window.auto_seq_config.finishSection ? `⚡ Abrindo próxima lição (Até o fim da seção)...` : `⚡ Abrindo lição ${window.auto_seq_state.current + 1} de ${window.auto_seq_state.target}...`;
        const progKey = window.auto_seq_config.finishSection ? "seq_stat_opening_section" : "seq_stat_opening";
        const progArgs = window.auto_seq_config.finishSection ? [] : [window.auto_seq_state.current + 1, window.auto_seq_state.target];
        updateAutoSeqState({ isRunning: true, statusText: progressText, statusKey: progKey, statusArgs: progArgs, statusType: "" });
        
        const lessonType = getNodeLessonType(targetLesson.meta.type);
        const ds = new DuolingoSkill(targetLesson.node, lessonType);
        if (isLegendaryAttempt) {
            ds.start('[data-test="legendary-node-button"]', true);
        } else {
            ds.start(null, false);
        }
    }, 1000);
}

let _lastAutoSeqStart = 0;
document.addEventListener("start_auto_sequence", (e) => {
    // Debounce: ignora disparos duplicados dentro de 500ms
    const now = Date.now();
    if (now - _lastAutoSeqStart < 500) {
        window.log("[Duo Tools] start_auto_sequence ignorado (debounce, duplicata em <500ms)");
        return;
    }
    _lastAutoSeqStart = now;

    const data = e.detail?.data || {};
    const finishSection = !!data.finishSection;
    const target = finishSection ? 999 : parseInt(data.target || window.auto_seq_config.target || 3, 10);
    const legendary = data.legendary !== undefined ? !!data.legendary : !!window.auto_seq_config.legendary;
    window.auto_seq_config = { enabled: true, target, legendary, finishSection };
    window._lastSeqOpenedLesson = null;
    updateAutoSeqState({ isRunning: true, current: 0, target, legendary, finishSection, completed: false, statusText: finishSection ? "⚡ Buscando até o fim da seção..." : "⚡ Buscando próxima lição...", statusKey: finishSection ? "seq_stat_searching_section" : "seq_stat_searching", statusArgs: [], statusType: "" });
    window.log("[Duo Tools] Sequência automática iniciada via comando! Meta:", target, "Titã:", legendary, "Finalizar Seção:", finishSection);
    
    const currentUrl = document.location.href;
    const isLessonUrl = currentUrl.includes('/lesson') || currentUrl.includes('/practice') || currentUrl.includes('/story') || currentUrl.includes('/legendary') || currentUrl.includes('/unit-test') || currentUrl.includes('/checkpoint') || currentUrl.includes('/placement');
    if (!isLessonUrl) {
        scheduleNextLessonInSequence();
    }
});

document.addEventListener("stop_auto_sequence", () => {
    window.auto_seq_config.enabled = false;
    if (window.autolingo) {
        if (window.autolingo.click_next_interval) {
            clearInterval(window.autolingo.click_next_interval);
            window.autolingo.click_next_interval = null;
        }
        window.autolingo.click_next_count = 0;
        window.autolingo.active_click_next = false;
        window.autolingo.solving = false;
    }
    if (window.ds) {
        window.ds.end();
        window.ds = null;
    }
    window._lastSeqOpenedLesson = null;
    if (window.chess_match_runtime?.autoEnabledBySequence) {
        window.chess_match_config.enabled = false;
        window.chess_match_runtime.autoEnabledBySequence = false;
        publishChessMatchState({ isRunning: false, statusKey: 'chess_stat_stopped', statusArgs: [], statusType: '' }, false);
    }
    updateAutoSeqState({ isRunning: false, current: 0, completed: false, statusText: "🛑 Sequência parada pelo usuário.", statusKey: "seq_stat_stopped", statusArgs: [], statusType: "" });
    window.log("[Duo Tools] Sequência automática cancelada.");
});

document.addEventListener("update_auto_seq_config", (e) => {
    const cfg = e.detail?.data || e.detail || {};
    if (cfg && Object.keys(cfg).length > 0) {
        window.auto_seq_config = { ...window.auto_seq_config, ...cfg };
        if (cfg.finishSection !== undefined) window.auto_seq_state.finishSection = !!cfg.finishSection;
        if (cfg.target !== undefined) {
            const newTarget = parseInt(cfg.target, 10) || 3;
            window.auto_seq_state.target = newTarget;
            if (window.auto_seq_state.completed || !window.auto_seq_state.isRunning || (!window.auto_seq_config.finishSection && (window.auto_seq_state.current || 0) >= newTarget)) {
                window.auto_seq_state.current = 0;
                window.auto_seq_state.completed = false;
            }
        }
        if (cfg.legendary !== undefined) window.auto_seq_state.legendary = !!cfg.legendary;
    }
});

document.addEventListener("update_auto_seq_state", (e) => {
    const st = e.detail?.data || e.detail || {};
    if (st && Object.keys(st).length > 0) {
        Object.assign(window.auto_seq_state, st);
    }
});

document.addEventListener("audio_node_skipped", () => {
    if (!window.auto_seq_state.isRunning || !window.auto_seq_config.enabled) return;
    scheduleNextLessonInSequence();
});

document.addEventListener("lesson_completed_transition", () => {
    if (!window.auto_seq_state.isRunning || !window.auto_seq_config.enabled) return;
    if (window._lastSeqOpenedLesson) {
        window._lastSeqOpenedLesson.fromCompletion = true;
        window._lastSeqOpenedLesson.completedAt = Date.now();
    }
    window.log("[Duo Tools] Conclusão de exercício detectada! Verificando progresso da sequência automática...");
    
    window.auto_seq_state.current = (window.auto_seq_state.current || 0) + 1;
    const currentTarget = window.auto_seq_config.target || window.auto_seq_state.target || 3;
    
    if (!window.auto_seq_config.finishSection && window.auto_seq_state.current >= currentTarget) {
        window.log(`[Duo Tools] Sequência concluída com sucesso! (${window.auto_seq_state.current}/${currentTarget})`);
        window.auto_seq_config.enabled = false;
        updateAutoSeqState({ isRunning: false, completed: true, statusText: `✅ Sequência de ${currentTarget} lições finalizada!`, statusKey: "seq_stat_finished", statusArgs: [currentTarget], statusType: "success" });
        return;
    }

    const nextStatus = window.auto_seq_config.finishSection ? `⚡ Concluído ${window.auto_seq_state.current} lições! Buscando próxima na seção...` : `⚡ Concluído ${window.auto_seq_state.current}/${currentTarget}! Preparando próxima lição...`;
    const nextKey = window.auto_seq_config.finishSection ? "seq_stat_next_section" : "seq_stat_next";
    const nextArgs = window.auto_seq_config.finishSection ? [window.auto_seq_state.current] : [window.auto_seq_state.current, currentTarget];
    updateAutoSeqState({ isRunning: true, statusText: nextStatus, statusKey: nextKey, statusArgs: nextArgs, statusType: "" });
    scheduleNextLessonInSequence();
});

// ─── Bot de Partida de Xadrez (vs Máquina ou Amigo) ───────────
window.chess_match_config = { enabled: false, strength: 'strong', autoStart: false, opponent: 'oscar', humanMode: false, humanMaxSec: 5 };
window.chess_match_runtime = {
    isThinking: false,
    lastPlayedFen: null,
    lastPlayedAt: 0,
    lastObservedFen: null,
    turnStartedAt: 0,
    plannedHumanDelayMs: 450,
    lastPublishedKey: null,
    lastAutoStartAt: 0,
    lastPostMatchClickAt: 0,
    isStartingMatch: false,
    autoEnabledBySequence: false,
};

function getRemainingChessClockSeconds() {
    try {
        const candidates = document.querySelectorAll('span, div, p, time');
        let minSeconds = null;
        for (const el of candidates) {
            if (el.closest('#duo-tools-widget-container')) continue;
            if (el.children.length > 0) continue;
            const txt = (el.textContent || '').trim();
            const m = txt.match(/^(\d{1,2}):(\d{2})$/);
            const sMatch = !m ? txt.match(/^(\d{1,2})s$/i) : null;
            if (!m && !sMatch) continue;
            const rect = el.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) continue;
            const secs = m ? (parseInt(m[1], 10) * 60 + parseInt(m[2], 10)) : parseInt(sMatch[1], 10);
            if (minSeconds === null || secs < minSeconds) {
                minSeconds = secs;
            }
        }
        return minSeconds;
    } catch (e) {
        return null;
    }
}

function computeHumanDelayMs(fen, cfg) {
    if (!cfg?.humanMode) return 450;

    const maxSec = Math.min(30, Math.max(1, Number(cfg.humanMaxSec) || 5));
    let minMs = Math.min(750, maxSec * 250);
    let maxMs = maxSec * 1000;

    // Na abertura, humanos jogam rápido; no 1º lance limitamos mais ainda para evitar derrota por inatividade
    const fullMove = parseInt((fen || '').split(' ')[5] || '10', 10);
    if (Number.isFinite(fullMove) && fullMove <= 1) {
        minMs = Math.min(minMs, 600);
        maxMs = Math.min(maxMs, 2200);
    } else if (Number.isFinite(fullMove) && fullMove <= 3) {
        minMs = Math.max(450, Math.round(minMs * 0.6));
        maxMs = Math.min(4000, Math.max(minMs + 300, Math.round(maxMs * 0.45)));
    }

    // Respeita o relógio restante da partida para nunca perder por tempo
    const remainingSec = getRemainingChessClockSeconds();
    if (remainingSec !== null) {
        if (remainingSec <= 12) {
            return Math.min(350, Math.max(200, Math.round(remainingSec * 25)));
        }
        if (remainingSec <= 35) {
            maxMs = Math.min(maxMs, Math.max(600, (remainingSec - 10) * 140));
            minMs = Math.min(minMs, Math.round(maxMs * 0.45));
        } else {
            const safeCapMs = Math.max(800, (remainingSec - 12) * 300);
            maxMs = Math.min(maxMs, safeCapMs);
            minMs = Math.min(minMs, Math.round(maxMs * 0.6));
        }
    }

    if (maxMs <= minMs) return Math.max(450, maxMs);
    // Média de 2 aleatórios gera distribuição mais natural (maioria no meio, alguns rápidos/lentos)
    const r = (Math.random() + Math.random()) / 2;
    return Math.max(450, Math.round(minMs + r * (maxMs - minMs)));
}

function publishChessMatchState(updates, syncEnabled) {
    const sig = `${updates.statusKey || ''}|${(updates.statusArgs || []).join(',')}|${syncEnabled ?? ''}`;
    if (sig === window.chess_match_runtime.lastPublishedKey && updates.isRunning === undefined && syncEnabled === undefined) {
        return;
    }
    window.chess_match_runtime.lastPublishedKey = sig;
    const msg = {
        source: 'duo-tools-chess-status',
        chessState: { ...updates, timestamp: Date.now() }
    };
    if (syncEnabled !== undefined) {
        msg.syncEnabled = !!syncEnabled;
    }
    window.postMessage(msg, '*');
}

function getChessSearchParams(strength) {
    if (strength === 'fast') return { maxDepth: 3, timeLimitMs: 220 };
    if (strength === 'max') return { maxDepth: 5, timeLimitMs: 1100 };
    return { maxDepth: 4, timeLimitMs: 550 };
}

const ACTIVE_CHESS_STATUSES = new Set(['playing', 'in_progress', 'active', 'started', 'ongoing']);

function findChessBoardCanvases() {
    const matchEl = document.querySelector('[data-test="challenge challenge-chessMatch"], [data-test="challenge challenge-chessPvpMatch"], [data-test^="challenge challenge-chess"], [data-test="challenge challenge-normal"]') || document.querySelector('[data-test^="challenge challenge-"]');
    const roots = matchEl ? [matchEl, document] : [document];
    const seen = new Set();
    const result = [];

    for (const searchRoot of roots) {
        const canvases = Array.from(searchRoot.querySelectorAll('canvas')).filter(c => {
            if (seen.has(c)) return false;
            const r = c.getBoundingClientRect();
            return r.width >= 200 && r.height >= 200;
        });
        canvases.sort((a, b) => {
            const aIsBoard = a.classList.contains('_3Lbq0') ? 1 : 0;
            const bIsBoard = b.classList.contains('_3Lbq0') ? 1 : 0;
            if (aIsBoard !== bIsBoard) return bIsBoard - aIsBoard;
            const ra = a.getBoundingClientRect();
            const rb = b.getBoundingClientRect();
            return (rb.width * rb.height) - (ra.width * ra.height);
        });
        for (const c of canvases) {
            seen.add(c);
            result.push(c);
        }
    }
    return result;
}

function getChessMatchContext() {
    let boardCanvas = null;
    let ctrl = null;
    let rive = null;
    let challengeState = null;

    for (const candidate of findChessBoardCanvases()) {
        let cCtrl = null;
        let cRive = null;
        let cState = null;
        let f = window.ru?.ReactFiber(candidate);
        for (let i = 0; i < 28 && f; i++) {
            if (f.memoizedProps?.challengeState && !cState) {
                cState = f.memoizedProps.challengeState;
            }
            let ms = f.memoizedState;
            while (ms) {
                const c = ms.memoizedState?.current;
                if (c && typeof c.makeMove === 'function' && typeof c.observeGameState === 'function') cCtrl = c;
                if (c && c.artboard && c.animator) cRive = c;
                ms = ms.next;
            }
            f = f.return;
        }
        if (cCtrl) {
            boardCanvas = candidate;
            ctrl = cCtrl;
            rive = cRive;
            challengeState = cState;
            break;
        }
    }

    if (!boardCanvas || !ctrl) return null;
    const gs = ctrl.observeGameState()?.g2?.();
    if (!gs || !gs.fen || gs.userColor == null || gs.currentPlayer == null) return null;

    const userColor = String(gs.userColor).toUpperCase().startsWith('B') ? 'b' : 'w';
    const currentPlayer = String(gs.currentPlayer).toUpperCase().startsWith('B') ? 'b' : 'w';

    const fObj = gs.fen;
    const rawActive = fObj.r1c_1;
    const active = (rawActive === 'w' || rawActive === 'b')
        ? rawActive
        : (fObj.activeColor ? (String(fObj.activeColor).toUpperCase().startsWith('B') ? 'b' : 'w') : currentPlayer);
    let castling = '';
    if (fObj.whiteCanCastleKingSide) castling += 'K';
    if (fObj.whiteCanCastleQueenSide) castling += 'Q';
    if (fObj.blackCanCastleKingSide) castling += 'k';
    if (fObj.blackCanCastleQueenSide) castling += 'q';
    if (!castling) castling = '-';

    let ep = '-';
    const rawEp = fObj.enPassantTargetSquare;
    if (rawEp && rawEp !== '-') {
        if (typeof rawEp === 'string' && /^[a-h][1-8]$/.test(rawEp)) {
            ep = rawEp;
        } else if (typeof rawEp === 'object' && typeof rawEp.col === 'number' && typeof rawEp.row === 'number') {
            ep = String.fromCharCode(97 + rawEp.col) + (rawEp.row + 1);
        }
    }

    const fen = `${fObj.piecePlacementString} ${active} ${castling} ${ep} ${fObj.halfMoveClock || 0} ${fObj.fullMoveNumber || 1}`;
    const matchStatus = String(challengeState?.guess?.matchState?.status || 'playing').toLowerCase();

    return { isPuzzle: false, boardCanvas, ctrl, rive, gs, fen, userColor, currentPlayer, matchStatus };
}

function getChessPuzzleContext() {
    for (const candidate of findChessBoardCanvases()) {
        let challenge = null;
        let challengeState = null;
        let rive = null;
        let f = window.ru?.ReactFiber(candidate);
        for (let i = 0; i < 28 && f; i++) {
            const mp = f.memoizedProps;
            if (mp?.challenge?.chessPuzzleInfo && !challenge) {
                challenge = mp.challenge;
            }
            if (mp?.challengeState && !challengeState) {
                challengeState = mp.challengeState;
            }
            let ms = f.memoizedState;
            while (ms) {
                const c = ms.memoizedState?.current;
                if (c && c.artboard && c.animator) rive = c;
                ms = ms.next;
            }
            f = f.return;
        }
        if (!challenge?.chessPuzzleInfo) continue;

        const guess = challengeState?.guess || {};
        const fen = guess.boardFen || challenge.fen;
        if (!fen) continue;

        const initialSide = String((challenge.fen || fen).split(' ')[1] || 'w').toLowerCase() === 'b' ? 'b' : 'w';
        const activeSide = String(fen.split(' ')[1] || initialSide).toLowerCase() === 'b' ? 'b' : 'w';
        const gradingType = String(guess.gradingState?.type || 'ungraded').toLowerCase();
        const nextBtn = document.querySelector('[data-test="player-next"]');
        const isNextVisible = !!(nextBtn && !nextBtn.disabled && nextBtn.getAttribute('aria-disabled') !== 'true' && nextBtn.getBoundingClientRect().width > 0);
        const matchStatus = (gradingType === 'correct' || isNextVisible) ? 'won' : 'playing';
        const isPuzzleError = gradingType === 'incorrect' || gradingType === 'suboptimal';
        const completedMoveCount = Number.isFinite(guess.completedMoveCount)
            ? guess.completedMoveCount
            : (Array.isArray(guess.moveHistory) ? guess.moveHistory.length : 0);

        return {
            isPuzzle: true,
            boardCanvas: candidate,
            rive,
            fen,
            userColor: initialSide,
            currentPlayer: activeSide,
            matchStatus,
            isPuzzleError,
            challenge,
            chessPuzzleInfo: challenge.chessPuzzleInfo,
            completedMoveCount,
            moveHistory: Array.isArray(guess.moveHistory) ? guess.moveHistory : []
        };
    }
    return null;
}

function findBestPuzzleMove(ctx, params) {
    const info = ctx.chessPuzzleInfo;
    if (info?.moveEvaluationsForPositions) {
        const shortFen = ctx.fen.trim().split(/\s+/).slice(0, 2).join(' ');
        let evals = info.moveEvaluationsForPositions[ctx.fen] || info.moveEvaluationsForPositions[shortFen];
        if (!evals) {
            for (const [k, v] of Object.entries(info.moveEvaluationsForPositions)) {
                if (k.trim().split(/\s+/).slice(0, 2).join(' ') === shortFen) {
                    evals = v;
                    break;
                }
            }
        }
        if (Array.isArray(evals)) {
            const correctEntry = evals.find(m => m?.moveCorrectness === 'correct' && m?.move);
            if (correctEntry) {
                return { uci: correctEntry.move.trim().toLowerCase(), depth: 0, score: 'puzzle' };
            }
        }
    }

    if (Array.isArray(info?.correctMoves) && info.correctMoves.length > 0) {
        const moves = (info.correctMoves.length === 1 && /\s/.test(info.correctMoves[0].trim()))
            ? info.correctMoves[0].trim().split(/\s+/).filter(Boolean)
            : info.correctMoves.map(m => String(m || '').trim()).filter(Boolean);
        const nextMove = moves[ctx.completedMoveCount];
        if (nextMove && /^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(nextMove)) {
            return { uci: nextMove.toLowerCase(), depth: 0, score: 'puzzle' };
        }
    }

    return findBestChessMove(ctx.fen, params);
}

async function clickChessCanvasAt(boardCanvas, x, y) {
    const opts = { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, view: window };
    boardCanvas.dispatchEvent(new PointerEvent('pointermove', { ...opts, buttons: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
    boardCanvas.dispatchEvent(new MouseEvent('mousemove', opts));
    boardCanvas.dispatchEvent(new PointerEvent('pointerdown', { ...opts, buttons: 1, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
    boardCanvas.dispatchEvent(new MouseEvent('mousedown', opts));
    boardCanvas.dispatchEvent(new PointerEvent('pointerup', { ...opts, buttons: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
    boardCanvas.dispatchEvent(new MouseEvent('mouseup', opts));
    boardCanvas.dispatchEvent(new MouseEvent('click', opts));
}

function getChessBoardGeometry(ctx) {
    const { boardCanvas, rive } = ctx;
    const rect = boardCanvas.getBoundingClientRect();
    let boardLeft = rect.left;
    let boardTop = rect.top;
    let sqSize = rect.width / 8;

    if (rive?.artboard?.bounds || (!ctx.isPuzzle && Math.abs(rect.width - rect.height) > 10)) {
        const aw = rive?.artboard?.bounds ? (rive.artboard.bounds.maxX - rive.artboard.bounds.minX) : 405;
        const ah = rive?.artboard?.bounds ? (rive.artboard.bounds.maxY - rive.artboard.bounds.minY) : 500;
        const scale = Math.min(rect.width / aw, rect.height / ah);
        const renderedW = aw * scale;
        const renderedH = ah * scale;
        boardLeft = rect.left + (rect.width - renderedW) / 2;
        boardTop = rect.top + (rect.height - renderedH) / 2 + ((ah - aw) / 2) * scale;
        sqSize = renderedW / 8;
    }

    let clipLeft = Math.max(rect.left, 0);
    let clipTop = Math.max(rect.top, 0);
    let clipRight = Math.min(rect.right, window.innerWidth);
    let clipBottom = Math.min(rect.bottom, window.innerHeight);
    let ancestor = boardCanvas.parentElement;
    for (let i = 0; i < 3 && ancestor; i++) {
        const ar = ancestor.getBoundingClientRect();
        if (ar.width > 0 && ar.height > 0) {
            clipLeft = Math.max(clipLeft, ar.left);
            clipTop = Math.max(clipTop, ar.top);
            clipRight = Math.min(clipRight, ar.right);
            clipBottom = Math.min(clipBottom, ar.bottom);
        }
        ancestor = ancestor.parentElement;
    }

    return { boardCanvas, boardLeft, boardTop, sqSize, clipLeft, clipTop, clipRight, clipBottom };
}

async function clickPromotionChoice(ctx, toSq, promo) {
    const { boardCanvas, boardLeft, boardTop, sqSize } = getChessBoardGeometry(ctx);
    const isBlack = ctx.userColor === 'b';
    const file = toSq.charCodeAt(0) - 97;
    const toCol = isBlack ? (7 - file) : file;

    // Popover "PROMOÇÃO DE PEÃO" do Rive: 4 ícones (Dama, Torre, Bispo, Cavalo) logo abaixo da fileira de promoção
    const promoOrder = ['q', 'r', 'b', 'n'];
    const idx = Math.max(0, promoOrder.indexOf((promo || 'q').toLowerCase()));

    const boxWidthCols = 4.2;
    const boxLeftCol = Math.max(0.15, Math.min(8 - boxWidthCols - 0.15, (toCol + 0.5) - boxWidthCols / 2));
    const iconX = boardLeft + (boxLeftCol + 0.58 + idx * 0.98) * sqSize;

    // Tenta na altura principal dos ícones (~1.90 casas do topo) e, se o FEN não mudar, ajusta levemente (~1.72 casas)
    for (const rowOffset of [1.90, 1.72]) {
        const iconY = boardTop + rowOffset * sqSize;
        await clickChessCanvasAt(boardCanvas, iconX, iconY);
        await new Promise(r => setTimeout(r, 260));
        const fresh = getChessMatchContext();
        if (!fresh || fresh.fen !== ctx.fen || fresh.currentPlayer !== ctx.userColor) {
            return true;
        }
    }
    return false;
}

async function executeChessMatchMove(ctx, uci, isRetry = false) {
    const { boardCanvas, boardLeft, boardTop, sqSize, clipLeft, clipTop, clipRight, clipBottom } = getChessBoardGeometry(ctx);
    const isBlack = ctx.userColor === 'b';

    const clickSq = async (sq) => {
        const file = sq.charCodeAt(0) - 97;
        const rank = parseInt(sq[1], 10);
        const col = isBlack ? (7 - file) : file;
        const row = isBlack ? (rank - 1) : (8 - rank);
        const sqLeft = boardLeft + col * sqSize;
        const sqTop = boardTop + row * sqSize;
        const sqRight = sqLeft + sqSize;
        const sqBottom = sqTop + sqSize;
        let x = sqLeft + 0.5 * sqSize;
        let y = sqTop + 0.5 * sqSize;
        const overlapLeft = Math.max(sqLeft, clipLeft);
        const overlapRight = Math.min(sqRight, clipRight);
        if (overlapRight > overlapLeft + 4 && (x < clipLeft + 4 || x > clipRight - 4)) {
            x = (overlapLeft + overlapRight) / 2;
        }
        const overlapTop = Math.max(sqTop, clipTop);
        const overlapBottom = Math.min(sqBottom, clipBottom);
        if (overlapBottom > overlapTop + 4 && (y < clipTop + 4 || y > clipBottom - 4)) {
            y = (overlapTop + overlapBottom) / 2;
        }
        await clickChessCanvasAt(boardCanvas, x, y);
    };

    const fromSq = uci.slice(0, 2);
    const toSq = uci.slice(2, 4);
    const promo = uci.length > 4 ? uci[4] : null;

    // Se um popover de promoção já estiver aberto de uma tentativa anterior, tenta completá-lo primeiro
    if (promo && window.chess_match_runtime.lastPromoPendingFen === ctx.fen) {
        const completed = await clickPromotionChoice(ctx, toSq, promo);
        if (completed) {
            window.chess_match_runtime.lastPromoPendingFen = null;
            return;
        }
    }

    // Em retentativa, se a peça de origem ficou selecionada da tentativa anterior, clicar no destino já conclui o lance
    if (isRetry && !promo) {
        await clickSq(toSq);
        await new Promise(r => setTimeout(r, 140));
        const afterTo = getChessMatchContext();
        if (!afterTo || afterTo.fen !== ctx.fen || afterTo.currentPlayer !== ctx.userColor) {
            window.chess_match_runtime.lastPromoPendingFen = null;
            return;
        }
    }

    await clickSq(fromSq);
    await new Promise(r => setTimeout(r, 140));
    await clickSq(toSq);

    if (promo) {
        window.chess_match_runtime.lastPromoPendingFen = ctx.fen;
        await new Promise(r => setTimeout(r, 320));
        // Se abrir picker DOM de promoção, tenta clicar; caso contrário clica no ícone do popover Rive no canvas
        const promoBtn = document.querySelector(`[data-test*="promotion-${promo}"], [data-test*="queen"], button[aria-label*="Dama" i], button[aria-label*="Queen" i]`);
        if (promoBtn) {
            promoBtn.click();
            window.chess_match_runtime.lastPromoPendingFen = null;
        } else {
            const ok = await clickPromotionChoice(ctx, toSq, promo);
            if (ok) {
                window.chess_match_runtime.lastPromoPendingFen = null;
            }
        }
    } else {
        window.chess_match_runtime.lastPromoPendingFen = null;
        await new Promise(r => setTimeout(r, 180));
        const fresh = getChessMatchContext();
        if (fresh && fresh.fen === ctx.fen && fresh.currentPlayer === ctx.userColor) {
            // Se o 2º clique foi ignorado durante animação, tenta clicar novamente no destino
            await clickSq(toSq);
        }
    }
}

async function tryClickPostMatchContinue() {
    if (window.location.href.includes('/chess-pvp-matchmaking')) return false;
    if (Date.now() - window.chess_match_runtime.lastPostMatchClickAt < 1500) return false;

    const isClickable = (el) => {
        if (!el || el.closest('#duo-tools-widget-container')) return false;
        if (el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
    };

    let targetBtn = null;
    const explicitSelectors = [
        '[data-test="player-next"]',
        '[data-test="cta-button"]',
        '[data-test="continue-button"]',
        '[data-test="chess-match-continue-button"]',
    ];
    for (const sel of explicitSelectors) {
        const candidates = document.querySelectorAll(sel);
        for (const el of candidates) {
            if (isClickable(el)) {
                targetBtn = el;
                break;
            }
        }
        if (targetBtn) break;
    }

    if (!targetBtn) {
        const buttons = document.querySelectorAll('button, [role="button"]');
        for (const el of buttons) {
            if (!isClickable(el)) continue;
            const testAttr = el.getAttribute('data-test') || '';
            if (testAttr === 'quit-button' || testAttr.includes('undo') || testAttr.includes('redo')) continue;
            const txt = (el.innerText || el.textContent || '').trim().toLowerCase();
            if (txt === 'continuar' || txt === 'continue' || txt.startsWith('continuar ') || txt === 'voltar' || txt === 'back') {
                targetBtn = el;
                break;
            }
        }
    }

    if (!targetBtn) return false;
    window.chess_match_runtime.lastPostMatchClickAt = Date.now();
    targetBtn.click();
    return true;
}

async function tryAutoStartNextChessMatchFromLobby() {
    if (window.chess_match_runtime.isStartingMatch) return false;
    if (window.location.href.includes('/chess-pvp-matchmaking')) return false;
    if (Date.now() - window.chess_match_runtime.lastAutoStartAt < 4500) return false;

    const playBtn = document.querySelector('[data-test="chess-match-play-button"]');
    if (!playBtn || playBtn.disabled || playBtn.getAttribute('aria-disabled') === 'true') return false;
    const rect = playBtn.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;

    window.chess_match_runtime.isStartingMatch = true;
    window.chess_match_runtime.lastAutoStartAt = Date.now();
    try {
        const oppKey = window.chess_match_config.opponent === 'anyone' ? 'anyone' : 'oscar';
        const oppBtn = document.querySelector(`[data-test="chess-match-button-${oppKey}"]`);
        if (oppBtn && !oppBtn.disabled && oppBtn.getAttribute('aria-disabled') !== 'true') {
            oppBtn.click();
            await new Promise(r => setTimeout(r, 250));
        }

        const freshPlayBtn = document.querySelector('[data-test="chess-match-play-button"]');
        if (freshPlayBtn && !freshPlayBtn.disabled && freshPlayBtn.getAttribute('aria-disabled') !== 'true') {
            publishChessMatchState({ statusKey: 'chess_stat_starting', statusArgs: [], statusType: '' });
            window.log?.(`[Duo Tools] Auto-iniciando partida de xadrez (oponente: ${oppKey})`);
            freshPlayBtn.click();
            return true;
        }
    } finally {
        window.chess_match_runtime.isStartingMatch = false;
    }
    return false;
}

async function runChessMatchStep(forceSingle = false) {
    if (window.chess_match_runtime.isThinking) return;

    const isMatchmaking = window.location.href.includes('/chess-pvp-matchmaking');
    if (isMatchmaking) return;

    const isLobbyPage = !!document.querySelector('[data-test="chess-match-play-button"]');
    const path = window.location.pathname || '';
    const isMatchUrl = /^\/chess-match(\/|$)/i.test(path) || path.includes('/chess-pvp') || /^\/chess-daily-puzzle-session(\/|$)/i.test(path);
    const isMatchPage = !isLobbyPage && (
        isMatchUrl
        || !!document.querySelector('[data-test="challenge challenge-chessMatch"], [data-test="challenge challenge-chessPvpMatch"], [data-test^="challenge challenge-chess"], [data-test="challenge challenge-normal"] canvas._3Lbq0')
    );
    if (!isMatchPage) {
        window.chess_match_runtime.lastPlayedFen = null;
        if (forceSingle) {
            publishChessMatchState({ statusKey: 'chess_stat_not_match', statusArgs: [], statusType: 'error' });
        } else if (window.chess_match_config.autoStart) {
            const started = await tryAutoStartNextChessMatchFromLobby();
            if (!started && window.chess_match_config.enabled) {
                publishChessMatchState({ statusKey: 'chess_stat_active', statusArgs: [], statusType: '' });
            }
        } else if (window.chess_match_config.enabled) {
            publishChessMatchState({ statusKey: 'chess_stat_active', statusArgs: [], statusType: '' });
        }
        return;
    }

    const ctx = getChessMatchContext() || getChessPuzzleContext();
    const shouldAutoAdvancePostMatch = !!(window.chess_match_config.autoStart || (window.auto_seq_config?.enabled && window.auto_seq_state?.isRunning));
    if (!ctx) {
        window.chess_match_runtime.lastPlayedFen = null;
        if (forceSingle) {
            publishChessMatchState({ statusKey: 'chess_stat_not_match', statusArgs: [], statusType: 'error' });
        } else if (shouldAutoAdvancePostMatch) {
            await tryClickPostMatchContinue();
        }
        return;
    }

    if (!ACTIVE_CHESS_STATUSES.has(ctx.matchStatus)) {
        // Nunca desativa o toggle manualmente do usuário; só desativa se foi ativado pela Sequência Automática
        window.chess_match_runtime.lastPlayedFen = null;
        if (window.chess_match_runtime.autoEnabledBySequence) {
            window.chess_match_config.enabled = false;
            window.chess_match_runtime.autoEnabledBySequence = false;
            publishChessMatchState({ isRunning: false, statusKey: 'chess_stat_ended', statusArgs: [], statusType: 'success' }, false);
        } else {
            publishChessMatchState({ statusKey: 'chess_stat_ended', statusArgs: [], statusType: 'success' });
        }
        if (!forceSingle && shouldAutoAdvancePostMatch) {
            await tryClickPostMatchContinue();
        }
        return;
    }

    if (!forceSingle && !window.chess_match_config.enabled) {
        return;
    }

    if (ctx.isPuzzleError) {
        return;
    }

    if (ctx.currentPlayer !== ctx.userColor) {
        window.chess_match_runtime.lastObservedFen = null;
        window.chess_match_runtime.lastPlayedFen = null;
        publishChessMatchState({ statusKey: 'chess_stat_wait_opponent', statusArgs: [], statusType: '' });
        return;
    }

    // Detecta mudança de turno/FEN para aguardar a animação do lance do oponente e o tempo humano (se ativo)
    if (window.chess_match_runtime.lastObservedFen !== ctx.fen) {
        window.chess_match_runtime.lastObservedFen = ctx.fen;
        window.chess_match_runtime.turnStartedAt = Date.now();
        window.chess_match_runtime.plannedHumanDelayMs = computeHumanDelayMs(ctx.fen, window.chess_match_config);
    }

    let isRetry = false;
    if (!forceSingle) {
        const requiredWaitMs = window.chess_match_config.humanMode
            ? Math.max(450, window.chess_match_runtime.plannedHumanDelayMs || 450)
            : 450;
        if (Date.now() - window.chess_match_runtime.turnStartedAt < requiredWaitMs) {
            if (window.chess_match_config.humanMode && requiredWaitMs > 650) {
                publishChessMatchState({ isRunning: !!window.chess_match_config.enabled, statusKey: 'chess_stat_human_thinking', statusArgs: [], statusType: '' });
            }
            return;
        }
        if (window.chess_match_runtime.lastPlayedFen === ctx.fen) {
            // Se já tentou jogar nesse FEN há menos de 900ms (ou 1800ms em puzzle para aguardar resposta do oponente), aguarda
            const retryWaitMs = ctx.isPuzzle ? 1800 : 900;
            if (Date.now() - window.chess_match_runtime.lastPlayedAt < retryWaitMs) {
                return;
            }
            isRetry = true;
            window.chess_match_runtime.lastPlayedFen = null;
        }
    }

    window.chess_match_runtime.isThinking = true;
    try {
        publishChessMatchState({ isRunning: !!window.chess_match_config.enabled, statusKey: 'chess_stat_thinking', statusArgs: [], statusType: '' });
        await new Promise(r => setTimeout(r, 30));

        const params = getChessSearchParams(window.chess_match_config.strength);
        const result = ctx.isPuzzle ? findBestPuzzleMove(ctx, params) : findBestChessMove(ctx.fen, params);
        if (!result || !result.uci) {
            publishChessMatchState({ isRunning: !!window.chess_match_config.enabled, statusKey: 'chess_stat_ended', statusArgs: [], statusType: 'success' });
            return;
        }

        const formatted = `${result.uci.slice(0, 2)} → ${result.uci.slice(2, 4)}`;
        window.chess_match_runtime.lastPlayedFen = ctx.fen;
        window.chess_match_runtime.lastPlayedAt = Date.now();
        window.log(`[Duo Tools] Xadrez Bot (${window.chess_match_config.strength}, d=${result.depth}, score=${result.score}): ${result.uci}`);
        await executeChessMatchMove(ctx, result.uci, isRetry);
        publishChessMatchState({
            statusKey: 'chess_stat_played',
            statusArgs: [formatted],
            statusType: 'success'
        });
    } catch (err) {
        window.chess_match_runtime.lastPlayedFen = null;
        if (window.logError) window.logError('chess_match_bot', err?.message || String(err), err?.stack);
    } finally {
        window.chess_match_runtime.isThinking = false;
    }
}

setInterval(() => {
    const seqActive = !!(window.auto_seq_config?.enabled && window.auto_seq_state?.isRunning);
    const inOscarMatch = /^\/chess-match(\/|$)/i.test(window.location.pathname || '')
        || !!document.querySelector('[data-test="challenge challenge-chessMatch"]');

    if (seqActive && inOscarMatch) {
        if (!window.chess_match_config.enabled) {
            window.chess_match_config.enabled = true;
            window.chess_match_runtime.autoEnabledBySequence = true;
            window.chess_match_runtime.lastPlayedFen = null;
            publishChessMatchState({ isRunning: true, statusKey: 'chess_stat_active', statusArgs: [], statusType: '' }, true);
        }
    } else if (!inOscarMatch && window.chess_match_runtime.autoEnabledBySequence) {
        window.chess_match_config.enabled = false;
        window.chess_match_runtime.autoEnabledBySequence = false;
        publishChessMatchState({ isRunning: false, statusKey: 'chess_stat_stopped', statusArgs: [], statusType: '' }, false);
    }

    if (!window.chess_match_config?.enabled && !window.chess_match_config?.autoStart && !(seqActive && inOscarMatch)) return;
    runChessMatchStep(false);
}, 550);

document.addEventListener("start_chess_match", (e) => {
    const data = e.detail?.data || {};
    if (data.strength) window.chess_match_config.strength = data.strength;
    if (data.autoStart !== undefined) window.chess_match_config.autoStart = !!data.autoStart;
    if (data.opponent === 'oscar' || data.opponent === 'anyone') window.chess_match_config.opponent = data.opponent;
    if (data.humanMode !== undefined) window.chess_match_config.humanMode = !!data.humanMode;
    if (data.humanMaxSec !== undefined) window.chess_match_config.humanMaxSec = Math.min(30, Math.max(1, Number(data.humanMaxSec) || 5));
    window.chess_match_config.enabled = true;
    window.chess_match_runtime.lastPlayedFen = null;
    window.chess_match_runtime.lastPublishedKey = null;
    publishChessMatchState({ isRunning: true, statusKey: 'chess_stat_active', statusArgs: [], statusType: '' });
    runChessMatchStep(false);
});

document.addEventListener("stop_chess_match", () => {
    window.chess_match_config.enabled = false;
    window.chess_match_runtime.isThinking = false;
    window.chess_match_runtime.lastPublishedKey = null;
    publishChessMatchState({ isRunning: false, statusKey: 'chess_stat_stopped', statusArgs: [], statusType: '' });
});

document.addEventListener("play_best_chess_move", (e) => {
    const data = e.detail?.data || {};
    if (data.strength) window.chess_match_config.strength = data.strength;
    window.chess_match_runtime.lastPlayedFen = null;
    window.chess_match_runtime.lastPublishedKey = null;
    runChessMatchStep(true);
});

document.addEventListener("update_chess_match_config", (e) => {
    const data = e.detail?.data || {};
    if (data.strength) window.chess_match_config.strength = data.strength;
    if (data.enabled !== undefined) window.chess_match_config.enabled = !!data.enabled;
    if (data.autoStart !== undefined) window.chess_match_config.autoStart = !!data.autoStart;
    if (data.opponent === 'oscar' || data.opponent === 'anyone') window.chess_match_config.opponent = data.opponent;
    if (data.humanMode !== undefined) {
        window.chess_match_config.humanMode = !!data.humanMode;
        if (window.chess_match_runtime.lastObservedFen) {
            window.chess_match_runtime.plannedHumanDelayMs = computeHumanDelayMs(window.chess_match_runtime.lastObservedFen, window.chess_match_config);
        }
    }
    if (data.humanMaxSec !== undefined) {
        window.chess_match_config.humanMaxSec = Math.min(30, Math.max(1, Number(data.humanMaxSec) || 5));
        if (window.chess_match_runtime.lastObservedFen && window.chess_match_config.humanMode) {
            window.chess_match_runtime.plannedHumanDelayMs = computeHumanDelayMs(window.chess_match_runtime.lastObservedFen, window.chess_match_config);
        }
    }
    if (window.chess_match_config.autoStart && !window.chess_match_runtime.isThinking) {
        runChessMatchStep(false);
    }
});
// Inicia: pede o extension_id para o content-script.js
window.dispatchEvent(new CustomEvent("get_extension_id", { detail: null }));
