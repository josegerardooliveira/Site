(function () {
  "use strict";

  /* ============================================================
     CONFIGURAÇÃO DO FIREBASE REALTIME DATABASE
     Substitua pelos dados do seu projeto no Console do Firebase.
  ============================================================ */
  const firebaseConfig = {
    apiKey: "AIzaSyD-LW85lvoO1nnav2KIre7rHJAr4dt6pys",
    authDomain: "bolaomegasena-fa7f7.firebaseapp.com",
    databaseURL: "https://bolaomegasena-fa7f7-default-rtdb.firebaseio.com",
    projectId: "bolaomegasena-fa7f7",
    storageBucket: "bolaomegasena-fa7f7.firebasestorage.app",
    messagingSenderId: "927397469252",
    appId: "1:927397469252:web:29caac3f2648cce9937011"
  };

  const BOLAO_ID = "bolao_principal";

  let dbRef = null;
  let isApplyingRemoteState = false;

  try {
    if (typeof firebase !== "undefined" && firebaseConfig.apiKey !== "SUA_API_KEY") {
      firebase.initializeApp(firebaseConfig);
      dbRef = firebase.database().ref(`boloes/${BOLAO_ID}`);
    }
  } catch (err) {
    console.warn("Firebase não inicializado:", err);
  }

  /* ============================================================
     ESTADO DA APLICAÇÃO & PERSISTÊNCIA
  ============================================================ */
  const STORAGE_KEY = "bolao_mega_sena_v1";

  const defaultState = {
    quotaValue: 10.0,
    participants: [], // { id, name, quotas, paid }
    games: [],        // { id, numbers: number[], cost: number }
    result: []        // number[] (até 6 dezenas únicas)
  };

  let state = loadState();
  let selectedNumbers = new Set();
  let editingParticipantId = null;
  let pendingConfirmCallback = null;

  function normalizeState(rawObj) {
    if (!rawObj || typeof rawObj !== "object") {
      return structuredClone(defaultState);
    }

    const quotaNum = Number(rawObj.quotaValue);
    const participants = Array.isArray(rawObj.participants)
      ? rawObj.participants
          .filter((p) => p && typeof p === "object")
          .map((p) => ({
            id: String(p.id || uid()),
            name: String(p.name || "").trim(),
            quotas: Math.max(1, parseInt(p.quotas, 10) || 1),
            paid: Boolean(p.paid)
          }))
          .filter((p) => p.name.length > 0)
      : [];

    const games = Array.isArray(rawObj.games)
      ? rawObj.games
          .filter((g) => g && typeof g === "object" && Array.isArray(g.numbers))
          .map((g) => {
            const cleanNums = Array.from(
              new Set(
                g.numbers
                  .map((n) => parseInt(n, 10))
                  .filter((n) => Number.isInteger(n) && n >= 1 && n <= 60)
              )
            ).sort((a, b) => a - b);

            const rawCost = Number(g.cost);
            return {
              id: String(g.id || uid()),
              numbers: cleanNums,
              cost: Number.isFinite(rawCost) && rawCost > 0 ? Math.round(rawCost * 100) / 100 : 0
            };
          })
          .filter((g) => g.numbers.length >= 6 && g.numbers.length <= 20)
      : [];

    const result = Array.isArray(rawObj.result)
      ? Array.from(
          new Set(
            rawObj.result
              .map((n) => parseInt(n, 10))
              .filter((n) => Number.isInteger(n) && n >= 1 && n <= 60)
          )
        ).slice(0, 6)
      : [];

    return {
      quotaValue: Number.isFinite(quotaNum) && quotaNum > 0 ? Math.round(quotaNum * 100) / 100 : 10.0,
      participants,
      games,
      result
    };
  }

  function writeLocalStorage(data) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (err) {
      document.getElementById("storageWarning").style.display = "block";
    }
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredClone(defaultState);
      return normalizeState(JSON.parse(raw));
    } catch (err) {
      document.getElementById("storageWarning").style.display = "block";
      return structuredClone(defaultState);
    }
  }

  function saveState() {
    writeLocalStorage(state);

    if (dbRef && !isApplyingRemoteState) {
      dbRef.set(state).catch((err) => {
        console.error("Erro ao salvar no Firebase Realtime Database:", err);
        showToast("Erro ao sincronizar com o Firebase.");
      });
    }
  }

  function syncInputsFromState() {
    quotaValueInput.value = state.quotaValue.toFixed(2);
    quotaValueDisplay.textContent = formatBRL(state.quotaValue);
    updateAmountPreview();
    syncResultInputs();
  }

  function renderAll() {
    renderSummary();
    renderParticipants();
    renderGames();
  }

  function applyRemoteState(remoteData) {
    if (!remoteData || typeof remoteData !== "object") return;
    isApplyingRemoteState = true;
    state = normalizeState(remoteData);
    writeLocalStorage(state);
    syncInputsFromState();
    renderAll();
    isApplyingRemoteState = false;
  }

  function startRealtimeSync() {
    if (!dbRef) return;

    dbRef.on(
      "value",
      (snapshot) => {
        const data = snapshot.val();
        if (data) {
          applyRemoteState(data);
        } else if (
          state.participants.length > 0 ||
          state.games.length > 0 ||
          state.result.length > 0
        ) {
          dbRef.set(state).catch((err) => {
            console.error("Erro ao enviar estado inicial ao Firebase:", err);
          });
        }
      },
      (err) => {
        console.error("Erro na escuta em tempo real do Firebase:", err);
        showToast("Falha na conexão em tempo real com o Firebase.");
      }
    );
  }

  /* ============================================================
     UTILITÁRIOS
  ============================================================ */
  const brlFormatter = new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL"
  });

  function formatBRL(value) {
    return brlFormatter.format(Number(value) || 0);
  }

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function escapeHTML(str) {
    const div = document.createElement("div");
    div.textContent = str;
    return div.innerHTML;
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
  }

  function showMessage(elementId, text, type = "error") {
    const el = document.getElementById(elementId);
    if (!text) {
      el.textContent = "";
      el.className = "form-message";
      return;
    }
    el.textContent = text;
    el.className = `form-message ${type}`;
  }

  /* ============================================================
     MODAIS (Confirmação e Edição)
  ============================================================ */
  const confirmModal = document.getElementById("confirmModal");
  const editModal = document.getElementById("editModal");

  function openConfirm(title, text, onConfirm) {
    document.getElementById("confirmModalTitle").textContent = title;
    document.getElementById("confirmModalText").textContent = text;
    pendingConfirmCallback = onConfirm;
    confirmModal.classList.add("open");
    document.getElementById("confirmCancelBtn").focus();
  }

  function closeConfirm() {
    confirmModal.classList.remove("open");
    pendingConfirmCallback = null;
  }

  document.getElementById("confirmCancelBtn").addEventListener("click", closeConfirm);
  document.getElementById("confirmOkBtn").addEventListener("click", () => {
    const cb = pendingConfirmCallback;
    closeConfirm();
    if (typeof cb === "function") cb();
  });

  confirmModal.addEventListener("click", (e) => {
    if (e.target === confirmModal) closeConfirm();
  });

  function openEditModal(participant) {
    editingParticipantId = participant.id;
    document.getElementById("editName").value = participant.name;
    document.getElementById("editQuotas").value = participant.quotas;
    showMessage("editMsg", "");
    editModal.classList.add("open");
    document.getElementById("editName").focus();
  }

  function closeEditModal() {
    editModal.classList.remove("open");
    editingParticipantId = null;
  }

  document.getElementById("editCancelBtn").addEventListener("click", closeEditModal);
  editModal.addEventListener("click", (e) => {
    if (e.target === editModal) closeEditModal();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeConfirm();
      closeEditModal();
    }
  });

  /* ============================================================
     RENDERIZAÇÃO: RESUMO
  ============================================================ */
  function renderSummary() {
    const totalParticipants = state.participants.length;
    let totalQuotas = 0;
    let paidQuotas = 0;
    let paidCount = 0;

    for (const p of state.participants) {
      totalQuotas += p.quotas;
      if (p.paid) {
        paidQuotas += p.quotas;
        paidCount++;
      }
    }

    const totalValue = totalQuotas * state.quotaValue;
    const receivedValue = paidQuotas * state.quotaValue;
    const pendingValue = totalValue - receivedValue;

    document.getElementById("kpiParticipants").textContent = totalParticipants;
    document.getElementById("kpiPaidCount").textContent = `${paidCount} pago(s)`;
    document.getElementById("kpiQuotas").textContent = totalQuotas;
    document.getElementById("kpiQuotaValueSub").textContent = `Cota: ${formatBRL(state.quotaValue)}`;
    document.getElementById("kpiTotalValue").textContent = formatBRL(totalValue);
    document.getElementById("kpiReceivedValue").textContent = formatBRL(receivedValue);
    document.getElementById("kpiPendingValue").textContent = formatBRL(pendingValue);
  }

  /* ============================================================
     RENDERIZAÇÃO: CONFIGURAÇÃO
  ============================================================ */
  const quotaValueInput = document.getElementById("quotaValueInput");
  const quotaValueDisplay = document.getElementById("quotaValueDisplay");
  const participantQuotasInput = document.getElementById("participantQuotas");
  const participantAmountPreview = document.getElementById("participantAmountPreview");

  function updateAmountPreview() {
    const q = parseInt(participantQuotasInput.value, 10);
    const validQ = Number.isInteger(q) && q > 0 ? q : 0;
    participantAmountPreview.textContent = formatBRL(validQ * state.quotaValue);
  }

  quotaValueInput.addEventListener("input", () => {
    const val = parseFloat(quotaValueInput.value);
    if (!Number.isFinite(val) || val <= 0) {
      quotaValueDisplay.textContent = "Valor inválido";
      return;
    }
    state.quotaValue = Math.round(val * 100) / 100;
    quotaValueDisplay.textContent = formatBRL(state.quotaValue);
    saveState();
    updateAmountPreview();
    renderSummary();
    renderParticipants();
  });

  participantQuotasInput.addEventListener("input", updateAmountPreview);

  /* ============================================================
     PARTICIPANTES (CRUD + Busca)
  ============================================================ */
  const searchInput = document.getElementById("searchParticipant");

  function renderParticipants() {
    const tbody = document.getElementById("participantsTableBody");
    const query = searchInput.value.trim().toLowerCase();

    const totalQuotas = state.participants.reduce((acc, p) => acc + p.quotas, 0);
    const filtered = state.participants.filter((p) =>
      p.name.toLowerCase().includes(query)
    );

    document.getElementById("participantCountLabel").textContent =
      query
        ? `Exibindo ${filtered.length} de ${state.participants.length} participante(s)`
        : `${state.participants.length} participante(s)`;

    if (state.participants.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" class="empty-state">Nenhum participante cadastrado ainda. Adicione o primeiro acima!</td></tr>`;
      return;
    }

    if (filtered.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" class="empty-state">Nenhum participante encontrado para "${escapeHTML(searchInput.value)}".</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered
      .map((p, idx) => {
        const amount = p.quotas * state.quotaValue;
        const pct = totalQuotas > 0 ? ((p.quotas / totalQuotas) * 100).toFixed(1).replace(".", ",") : "0,0";
        const statusClass = p.paid ? "status-pago" : "status-pendente";
        const statusLabel = p.paid ? "Pago" : "Pendente";
        return `
          <tr>
            <td>${idx + 1}</td>
            <td><strong>${escapeHTML(p.name)}</strong></td>
            <td class="text-center">
              ${p.quotas}
              <span class="pct-badge">(${pct}%)</span>
            </td>
            <td class="text-right">${formatBRL(amount)}</td>
            <td class="text-center">
              <button
                type="button"
                class="status-toggle ${statusClass}"
                data-action="toggle-status"
                data-id="${p.id}"
                title="Clique para alternar status"
              >
                ${statusLabel}
              </button>
            </td>
            <td class="text-right no-print">
              <div class="row-actions">
                <button type="button" class="btn-secondary btn-sm" data-action="edit" data-id="${p.id}">Editar</button>
                <button type="button" class="btn-danger-outline" data-action="delete" data-id="${p.id}">Excluir</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  searchInput.addEventListener("input", renderParticipants);

  document.getElementById("participantForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const nameEl = document.getElementById("participantName");
    const quotasEl = document.getElementById("participantQuotas");
    const name = nameEl.value.trim();
    const quotas = parseInt(quotasEl.value, 10);

    if (!name) {
      showMessage("participantMsg", "Informe o nome do participante.");
      nameEl.focus();
      return;
    }
    if (!Number.isInteger(quotas) || quotas < 1) {
      showMessage("participantMsg", "A quantidade de cotas deve ser um número inteiro igual ou maior que 1.");
      quotasEl.focus();
      return;
    }

    state.participants.push({
      id: uid(),
      name,
      quotas,
      paid: false
    });

    saveState();
    renderSummary();
    renderParticipants();
    showMessage("participantMsg", "");
    showToast(`${name} adicionado(a) ao bolão!`);

    nameEl.value = "";
    quotasEl.value = "1";
    updateAmountPreview();
    nameEl.focus();
  });

  document.getElementById("participantsTableBody").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const id = btn.dataset.id;
    const action = btn.dataset.action;
    const p = state.participants.find((item) => item.id === id);
    if (!p) return;

    if (action === "toggle-status") {
      p.paid = !p.paid;
      saveState();
      renderSummary();
      renderParticipants();
    } else if (action === "edit") {
      openEditModal(p);
    } else if (action === "delete") {
      openConfirm(
        "Excluir participante",
        `Tem certeza de que deseja excluir "${p.name}" (${p.quotas} cota(s)) do bolão?`,
        () => {
          state.participants = state.participants.filter((item) => item.id !== id);
          saveState();
          renderSummary();
          renderParticipants();
          showToast("Participante excluído.");
        }
      );
    }
  });

  document.getElementById("editParticipantForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = document.getElementById("editName").value.trim();
    const quotas = parseInt(document.getElementById("editQuotas").value, 10);

    if (!name) {
      showMessage("editMsg", "Informe o nome do participante.");
      return;
    }
    if (!Number.isInteger(quotas) || quotas < 1) {
      showMessage("editMsg", "A quantidade de cotas deve ser no mínimo 1.");
      return;
    }

    const p = state.participants.find((item) => item.id === editingParticipantId);
    if (p) {
      p.name = name;
      p.quotas = quotas;
      saveState();
      renderSummary();
      renderParticipants();
      showToast("Participante atualizado.");
    }
    closeEditModal();
  });

  /* ============================================================
     VOLANTE DIGITAL (1 a 60) E JOGOS
  ============================================================ */
  const volanteGrid = document.getElementById("volanteGrid");

  function buildVolante() {
    const frag = document.createDocumentFragment();
    for (let n = 1; n <= 60; n++) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "num-btn";
      btn.textContent = pad2(n);
      btn.dataset.num = String(n);
      btn.setAttribute("aria-label", `Número ${n}`);
      btn.setAttribute("aria-pressed", "false");
      frag.appendChild(btn);
    }
    volanteGrid.appendChild(frag);
  }

  function syncVolanteUI() {
    const buttons = volanteGrid.querySelectorAll(".num-btn");
    buttons.forEach((btn) => {
      const n = Number(btn.dataset.num);
      const isSelected = selectedNumbers.has(n);
      btn.classList.toggle("selected", isSelected);
      btn.setAttribute("aria-pressed", isSelected ? "true" : "false");
    });

    const sorted = Array.from(selectedNumbers).sort((a, b) => a - b);
    document.getElementById("selectedCountText").textContent =
      `Dezenas selecionadas: ${sorted.length} (mín. 6, máx. 20)`;
    document.getElementById("selectedPreviewText").textContent =
      sorted.length > 0 ? sorted.map(pad2).join(" - ") : "";
  }

  volanteGrid.addEventListener("click", (e) => {
    const btn = e.target.closest(".num-btn");
    if (!btn) return;
    const n = Number(btn.dataset.num);
    showMessage("gameMsg", "");

    if (selectedNumbers.has(n)) {
      selectedNumbers.delete(n);
    } else {
      if (selectedNumbers.size >= 20) {
        showMessage("gameMsg", "Limite máximo de 20 dezenas por jogo atingido.");
        return;
      }
      selectedNumbers.add(n);
    }
    syncVolanteUI();
  });

  document.getElementById("btnClearSelection").addEventListener("click", () => {
    selectedNumbers.clear();
    syncVolanteUI();
    showMessage("gameMsg", "");
  });

  document.getElementById("btnSurpresinha").addEventListener("click", () => {
    const qtyInput = document.getElementById("surpresinhaQty");
    const qty = parseInt(qtyInput.value, 10);
    if (!Number.isInteger(qty) || qty < 6 || qty > 20) {
      showMessage("gameMsg", "Escolha entre 6 e 20 dezenas para a Surpresinha.");
      qtyInput.focus();
      return;
    }
    const pool = Array.from({ length: 60 }, (_, i) => i + 1);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    selectedNumbers = new Set(pool.slice(0, qty));
    syncVolanteUI();
    showMessage("gameMsg", "");
  });

  document.getElementById("btnAddGame").addEventListener("click", () => {
    const sorted = Array.from(selectedNumbers).sort((a, b) => a - b);
    if (sorted.length < 6) {
      showMessage("gameMsg", "Selecione pelo menos 6 dezenas para adicionar o jogo.");
      return;
    }
    if (sorted.length > 20) {
      showMessage("gameMsg", "Cada jogo pode ter no máximo 20 dezenas.");
      return;
    }

    const key = sorted.join("-");
    const isDuplicate = state.games.some((g) => g.numbers.join("-") === key);
    if (isDuplicate) {
      showMessage("gameMsg", "Este jogo já foi cadastrado (jogo duplicado).");
      return;
    }

    const costRaw = document.getElementById("gameCostInput").value;
    const cost = costRaw !== "" ? Math.max(0, parseFloat(costRaw) || 0) : 0;

    state.games.push({
      id: uid(),
      numbers: sorted,
      cost: Math.round(cost * 100) / 100
    });

    saveState();
    selectedNumbers.clear();
    syncVolanteUI();
    showMessage("gameMsg", "");
    renderGames();
    showToast("Jogo adicionado!");
  });

  function renderGames() {
    const list = document.getElementById("gamesList");
    const footer = document.getElementById("gamesFooter");
    const resultSet = new Set(state.result);
    const hasResult = resultSet.size > 0;

    if (state.games.length === 0) {
      list.innerHTML = `<div class="empty-state">Nenhum jogo cadastrado ainda. Selecione as dezenas no volante acima ou use a Surpresinha.</div>`;
      footer.style.display = "none";
      return;
    }

    let totalCost = 0;
    list.innerHTML = state.games
      .map((g, idx) => {
        totalCost += g.cost || 0;
        const hits = hasResult ? g.numbers.filter((n) => resultSet.has(n)).length : 0;
        let hitLabel = "";
        if (hasResult) {
          let premio = "";
          if (hits === 4) premio = " — QUADRA!";
          else if (hits === 5) premio = " — QUINA!";
          else if (hits === 6) premio = " — SENA!";
          const cls = hits >= 4 ? "hit-badge prize" : "hit-badge";
          hitLabel = `<span class="${cls}">${hits} acerto(s)${premio}</span>`;
        }

        const ballsHTML = g.numbers
          .map((n) => {
            const hitClass = hasResult && resultSet.has(n) ? " hit" : "";
            return `<span class="ball${hitClass}">${pad2(n)}</span>`;
          })
          .join("");

        const costText = g.cost > 0 ? ` • Aposta: ${formatBRL(g.cost)}` : "";

        return `
          <div class="game-item">
            <div>
              <div class="game-meta">
                <strong>Jogo ${idx + 1} (${g.numbers.length} dezenas)${costText}</strong>
                ${hitLabel}
              </div>
              <div class="balls-row">${ballsHTML}</div>
            </div>
            <div class="game-actions no-print">
              <button type="button" class="btn-danger-outline" data-delete-game="${g.id}">Excluir</button>
            </div>
          </div>
        `;
      })
      .join("");

    footer.style.display = "flex";
    document.getElementById("gamesTotalCount").textContent = `Total de jogos: ${state.games.length}`;
    document.getElementById("gamesTotalCost").textContent = `Total apostado: ${formatBRL(totalCost)}`;
  }

  document.getElementById("gamesList").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-delete-game]");
    if (!btn) return;
    const id = btn.dataset.deleteGame;
    openConfirm("Excluir jogo", "Deseja remover este jogo da lista do bolão?", () => {
      state.games = state.games.filter((g) => g.id !== id);
      saveState();
      renderGames();
      showToast("Jogo removido.");
    });
  });

  /* ============================================================
     CONFERÊNCIA DO RESULTADO
  ============================================================ */
  const resultInputs = Array.from(document.querySelectorAll("#resultInputs input"));

  function syncResultInputs() {
    resultInputs.forEach((input, idx) => {
      input.value = state.result[idx] !== undefined ? state.result[idx] : "";
    });
  }

  function readResultInputs() {
    const nums = [];
    const seen = new Set();
    let error = "";

    for (const input of resultInputs) {
      if (input.value === "") continue;
      const n = parseInt(input.value, 10);
      if (!Number.isInteger(n) || n < 1 || n > 60) {
        error = "As dezenas sorteadas devem estar entre 1 e 60.";
        break;
      }
      if (seen.has(n)) {
        error = `A dezena ${pad2(n)} foi digitada mais de uma vez.`;
        break;
      }
      seen.add(n);
      nums.push(n);
    }

    if (error) {
      showMessage("resultMsg", error);
      return;
    }
    showMessage("resultMsg", "");
    state.result = nums;
    saveState();
    renderGames();
  }

  resultInputs.forEach((input) => {
    input.addEventListener("input", readResultInputs);
  });

  document.getElementById("btnClearResult").addEventListener("click", () => {
    state.result = [];
    syncResultInputs();
    showMessage("resultMsg", "");
    saveState();
    renderGames();
  });

  /* ============================================================
     EXPORTAR / IMPORTAR JSON, IMPRIMIR E LIMPAR TUDO
  ============================================================ */
  document.getElementById("btnExport").addEventListener("click", () => {
    const payload = JSON.stringify(state, null, 2);
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `bolao-mega-sena-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("Backup exportado com sucesso!");
  });

  const importFile = document.getElementById("importFile");
  document.getElementById("btnImportTrigger").addEventListener("click", () => {
    importFile.click();
  });

  importFile.addEventListener("change", () => {
    const file = importFile.files && importFile.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!parsed || typeof parsed !== "object") throw new Error("Formato inválido");
        state = normalizeState(parsed);
        saveState();
        syncInputsFromState();
        renderAll();
        showToast("Dados importados com sucesso!");
      } catch (err) {
        showToast("Erro ao importar: arquivo JSON inválido.");
      } finally {
        importFile.value = "";
      }
    };
    reader.readAsText(file);
  });

  document.getElementById("btnPrint").addEventListener("click", () => {
    window.print();
  });

  document.getElementById("btnClearAll").addEventListener("click", () => {
    openConfirm(
      "Limpar todos os dados",
      "Isso apagará todos os participantes, jogos e o resultado informado. Deseja continuar?",
      () => {
        state = structuredClone(defaultState);
        selectedNumbers.clear();
        saveState();
        syncInputsFromState();
        syncVolanteUI();
        renderAll();
        showToast("Todos os dados foram apagados.");
      }
    );
  });

  /* ============================================================
     INICIALIZAÇÃO
  ============================================================ */
  buildVolante();
  syncVolanteUI();
  syncInputsFromState();
  renderAll();
  startRealtimeSync();
})();
