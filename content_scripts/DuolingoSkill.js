// DuolingoSkill.js — portado do Autolingo sem modificações de lógica
// Remove verificações de paywall (tudo liberado no Duo Tools)

import DuolingoChallenge from "./DuolingoChallenge.js"

export default class DuolingoSkill {
    constructor (skill_node, type) {
        // Para qualquer sessão anterior que ainda esteja rodando
        if (window.ds && window.ds !== this) {
            clearInterval(window.ds.state_machine);
            window.ds.state_machine = null;
        }
        window.ds = this;
        this.skill_node = skill_node;
        this.type = type;
    }

    start = (start_button_selector, is_final_level) => {
        this.is_final_level = is_final_level;

        try {
            const btn = this.skill_node.children[0];
            if (btn) {
                const fiber = window.ru?.ReactFiber(btn);
                if (fiber?.memoizedProps?.onClick) {
                    fiber.memoizedProps.onClick(new MouseEvent('click', { bubbles: true }));
                } else {
                    btn.click();
                }
            }
        } catch (e) {
            window.log("[Duo Tools] Erro ignorado ao abrir nó da trilha:", e);
        }
        
        const clickStartButtons = () => {
            if (this.is_final_level) {
                const btn = document.querySelector(start_button_selector) 
                         || document.querySelector('[data-test="legendary-node-button"]')
                         || document.querySelector('[data-test="start-button"]') 
                         || document.querySelector('[data-test="lesson-button"]')
                         || document.querySelector('[data-test="audio-lesson-button"]')
                         || document.querySelector('[data-test="duo-radio-button"]')
                         || document.querySelector('[data-test="listen-button"]')
                         || document.querySelector('[data-test="radio-button"]')
                         || document.querySelector('[data-test="story-review-button"]') 
                         || document.querySelector('[data-test="practice-node-button"]') 
                         || Array.from(document.querySelectorAll('button')).find(b => {
                               const txt = b.textContent?.trim().toLowerCase() || "";
                               return txt === "iniciar" || txt === "start" || txt.includes("começar") || txt.includes("praticar") || txt.includes("ouvir") || txt.includes("listen") || txt.includes("ler") || txt.includes("read");
                           });
                try {
                    btn?.click();
                } catch(e) { window.log("[Duo Tools] Erro ignorado ao clicar start (Titã):", e); }
                setTimeout(() => {
                    const startConfirm = document.querySelector('[data-test="legendary-start-button"], [data-test="start-button"]') || 
                                         Array.from(document.querySelectorAll('button, a[href]')).find(b => {
                                             if (b.closest('nav') || b.closest('[data-test="left-sidebar"]') || b.getAttribute('data-test')?.endsWith('-nav')) return false;
                                             const txt = b.textContent?.trim().toLowerCase() || "";
                                             return txt === "iniciar" || txt === "start" || txt.includes("começar") || txt.includes("praticar");
                                         });
                    try {
                        startConfirm?.click();
                    } catch(e) { window.log("[Duo Tools] Erro ignorado no startConfirm:", e); }
                }, 200);
            } else {
                const btn = document.querySelector('[data-test="start-button"]') 
                         || document.querySelector('[data-test="lesson-button"]')
                         || document.querySelector('[data-test="audio-lesson-button"]')
                         || document.querySelector('[data-test="duo-radio-button"]')
                         || document.querySelector('[data-test="listen-button"]')
                         || document.querySelector('[data-test="radio-button"]')
                         || document.querySelector('[data-test="story-review-button"]') 
                         || document.querySelector('[data-test="practice-node-button"]') 
                         || (start_button_selector ? document.querySelector(start_button_selector) : null)
                         || Array.from(document.querySelectorAll('button, a[href]')).find(b => {
                               if (b.closest('nav') || b.closest('[data-test="left-sidebar"]') || b.getAttribute('data-test')?.endsWith('-nav')) return false;
                               const txt = b.textContent?.trim().toLowerCase() || "";
                               return txt === "iniciar" || txt === "start" || txt.includes("começar") || txt.includes("praticar") || txt.includes("ouvir") || txt.includes("listen") || txt.includes("ler") || txt.includes("read");
                           });
                try {
                    btn?.click();
                } catch(e) { window.log("[Duo Tools] Erro ignorado ao clicar start (Normal):", e); }
            }
        };

        clickStartButtons();
        setTimeout(clickStartButtons, 200);
        setTimeout(clickStartButtons, 600);

        if (this.type === "lesson" || this.type === "audio") {
            setTimeout(() => {
                this.state_machine = setInterval(this.complete_challenge, window.solver_delay);
            }, 3500);
        } else if (this.type === "story") {
            setTimeout(() => {
                this.solve_whole_story();
            }, 3500);
        } else {
            // Tipo desconhecido — trata como lição normal (mais seguro que ignorar)
            window.log?.(`[Duo Tools] tipo de lição não mapeado: ${this.type}. Tratando como lesson.`);
            setTimeout(() => {
                this.state_machine = setInterval(this.complete_challenge, window.solver_delay);
            }, 3500);
        }
    }

    end () {
        clearInterval(this.state_machine);
        if (this.current_challenge) {
            this.current_challenge.end();
        }
        window.log("[Duo Tools] Lição/história concluída, parando o autocompleter!");
    }

    solve_whole_story () {
        this.state_machine = setInterval(() => {
            // Se voltou para o mapa, a história terminou — para o intervalo
            if (window.location.href.includes("duolingo.com/learn") && document.querySelector('[data-test="skill-path"]')) {
                clearInterval(this.state_machine);
                this.state_machine = null;
                if (this.current_challenge) this.current_challenge.end();
                if (window.autolingo) window.autolingo.end();
                window.ds = null;
                window.log("[Duo Tools] Voltou ao mapa (história concluída), parando autocompleter.");
                return;
            }

            const challenge = new DuolingoChallenge();
            if (!challenge.solve_story()) {
                // Se continueStory não executou (ex: tela final de pontuação ou intervalo), tenta Continuar
                challenge.click_next();
            }
        }, window.solver_delay);
    }

    complete_challenge = () => {
        if (window?.autolingo?.solving) {
            return; // não tenta resolver a mesma coisa duas vezes
        }

        // Se voltou para a home page e a trilha está visível, a licão terminou
        if (window.location.href.includes("duolingo.com/learn") && document.querySelector('[data-test="skill-path"]')) {
            clearInterval(this.state_machine);
            this.state_machine = null;
            if (this.current_challenge) this.current_challenge.end();
            if (window.autolingo) window.autolingo.end();
            window.ds = null;
            window.log("[Duo Tools] Voltou ao mapa, parando autocompleter.");
            return;
        }

        // Antes de tentar achar nó de status do React, verifica proativamente se há botão de pular fala
        this.current_challenge = new DuolingoChallenge();
        if (this.current_challenge.proactive_speech_skip()) {
            return;
        }

        // Tenta encontrar o status node com múltiplas estratégias (resiliência a mudanças de CSS)
        let status_node = document.querySelector('[data-test="player-next"]')?.closest('[class*="_"]');
        if (!status_node) {
            status_node = document.querySelector('[data-test="challenge-header"]')?.closest('[class*="_"]');
        }
        if (!status_node) {
            status_node = document.getElementsByClassName("_3yE3H")[0];
        }
        // Fallback: busca via React Fiber em elementos candidatos
        if (!status_node) {
            const candidates = Array.from(document.querySelectorAll('div, section')).slice(0, 60);
            for (const el of candidates) {
                try {
                    const fiber = window.ru?.ReactFiber(el);
                    if (fiber?.return?.return?.memoizedProps?.player?.status) {
                        status_node = el;
                        break;
                    }
                } catch (_) { /* ignora */ }
            }
        }
        if (!status_node) {
            // Só loga a cada 10 falhas para evitar poluir o log
            this._statusNodeMissCount = (this._statusNodeMissCount || 0) + 1;
            if (this._statusNodeMissCount <= 1 || this._statusNodeMissCount % 10 === 0) {
                window.log(`[Duo Tools] não encontrou o status node! (${this._statusNodeMissCount}x)`);
            }
            return;
        }
        this._statusNodeMissCount = 0;

        let status;
        try {
            const fiber = window.ru.ReactFiber(status_node);
            status = fiber?.return?.return?.memoizedProps?.player?.status
                  || fiber?.return?.memoizedProps?.player?.status
                  || fiber?.memoizedProps?.player?.status;
        } catch (_) { /* ignora */ }

        if (!status) {
            return;
        }
        switch (status) {
            case "LOADING":
                break;
            case "SKILL_PRACTICE_SPLASH":
            case "CHECKPOINT_TEST_SPLASH":
            case "FINAL_LEVEL_DUO":
            case "LEGENDARY_DUO":
            case "UNIT_TEST_SPLASH":
            case "CAPSTONE_REVIEW_SPLASH":
                this.current_challenge = new DuolingoChallenge();
                this.current_challenge.click_next();
                break;
            case "GLOBAL_PRACTICE_SPLASH":
                this.current_challenge = new DuolingoChallenge();
                this.current_challenge.click_next();
                break;
            case "GUESSING":
                this.current_challenge = new DuolingoChallenge();
                this.current_challenge.solve().then(() => {
                    this.current_challenge.click_next();
                    this.current_challenge.click_next();
                    window.autolingo.solving = false;
                }).catch(error => {
                    console.error(error);
                    if (window.logDiagnostic) window.logDiagnostic('solver_guessing_error', '[Solver] Erro durante solve() no status GUESSING', { error: error?.message || String(error) }, 'error');
                });
                break;
            case "SHOWING":
                break;
            case "BLAMING":
                // Resposta errada — captura o feedback do Duolingo para diagnóstico
                if (window.logDiagnostic) {
                    // Tenta ler o texto de correção exibido pelo Duolingo
                    const blameContainer = document.querySelector('[data-test="blame-incorrect"]')
                                         || document.querySelector('[class*="blame"]')
                                         || document.querySelector('[class*="incorrect"]');
                    const correctionEl = document.querySelector('[class*="correct"]');
                    const blameText = blameContainer?.textContent?.trim().substring(0, 100) || '';
                    const correctionText = correctionEl?.textContent?.trim().substring(0, 100) || '';
                    const challengeType = window.autolingo?.challenge_type || '';
                    const challengeId = window.autolingo?.challenge_id || '';
                    window.logDiagnostic('solver_blame_feedback', '[Solver] Duolingo rejeitou a resposta (BLAMING)', {
                        challengeType,
                        challengeId,
                        blameText,
                        correctionText,
                        sourceLang: window.autolingo?.source_language,
                        targetLang: window.autolingo?.target_language
                    }, 'warn');
                }
                this.current_challenge = new DuolingoChallenge();
                this.current_challenge.click_next();
                break;
            case "GRADING":
                break;
            case "SLIDING":
            case "PARTIAL_XP_DUO_SLIDING":
            case "COACH_DUO_SLIDING":
            case "HARD_MODE_DUO_SLIDING":
                // Animação de transição — avança para não ficar travado
                this.current_challenge = new DuolingoChallenge();
                this.current_challenge.click_next();
                break;
            case "COACH_DUO_SPLASH":
            case "DOACH_DUO":
            case "COACH_DUO":
            case "HARD_MODE_DUO":
            case "PARTIAL_XP_DUO":
                this.current_challenge = new DuolingoChallenge();
                this.current_challenge.click_next();
                break;
            case "COACH_DUO_SUBMITTING":
            case "SUBMITTING":
                break;
            case "END_CAROUSEL":
                this.current_challenge = new DuolingoChallenge();
                this.current_challenge.click_next();
                this.current_challenge.click_next();
                this.current_challenge.click_next();
                break;
            case "PLUS_AD":
                this.current_challenge = new DuolingoChallenge();
                this.current_challenge.click_next();
                break;
            case "PRE_LESSON_TIP_SPLASH":
            case "GRAMMAR_SKILL_SPLASH":
                document.querySelector("[data-test=player-next]")?.click();
                Array.from(document.querySelectorAll("span")).forEach(e => {
                    if (e.innerText.toLowerCase().includes("start lesson") || e.innerText.toLowerCase().includes("let's go")) {
                        e?.click();
                    }
                });
                break;
            default:
                if (window.logDiagnostic) {
                    window.logDiagnostic('solver_status', `[Solver] Status desconhecido: ${status}`, { status }, 'warn');
                }
                console.log("[Duo Tools] STATUS DESCONHECIDO: " + status);
                break;
        }

        // Detecção de "Fim de Vidas" — modal de compra de vidas/hearts
        const heartsModal = document.querySelector('[data-test="hearts-empty-state"]')
                         || document.querySelector('[data-test="no-hearts"]')
                         || document.querySelector('[class*="hearts-empty"]');
        if (!heartsModal) {
            // Fallback: busca por texto em botões que indiquem falta de vidas
            const allButtons = Array.from(document.querySelectorAll('button, [role="button"]'));
            const heartsBtn = allButtons.find(b => {
                const text = b.textContent?.trim().toLowerCase() || '';
                return text.includes('sem vidas') || text.includes('no hearts') || text.includes('get hearts')
                    || text.includes('refill hearts') || text.includes('comprar vidas');
            });
            if (heartsBtn) {
                if (window.logDiagnostic) {
                    window.logDiagnostic('solver_hearts', '[Solver] Modal de fim de vidas detectado (via texto de botão)', {
                        buttonText: heartsBtn.textContent?.trim().substring(0, 60)
                    }, 'warn');
                }
                window.log("[Duo Tools] Fim de vidas detectado! Parando automação.");
                clearInterval(this.state_machine);
                this.state_machine = null;
                window.ds = null;
            }
        } else {
            if (window.logDiagnostic) {
                window.logDiagnostic('solver_hearts', '[Solver] Modal de fim de vidas detectado (via seletor)', {}, 'warn');
            }
            window.log("[Duo Tools] Fim de vidas detectado! Parando automação.");
            clearInterval(this.state_machine);
            this.state_machine = null;
            window.ds = null;
        }
    }
}
