const EXTENSOES = [
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
];

const LARGURA_FRACAO = 0.22;
const MARGEM = 40;
const JPEG_QUALIDADE = 1;
/** Paralelismo ao exportar (cada foto decodificada ocupa muita RAM). */
const EXPORT_CONCORRENCIA = Math.min(
  6,
  Math.max(2, Math.floor((navigator.hardwareConcurrency || 4) / 2)),
);
/** Miniaturas na grade (lado maior do bitmap decodificado). */
const THUMB_MAX = 520;
const CHUNKS_THUMB = 10;

function tamanhoPreviewComparador() {
  const w = window.innerWidth || 1200;
  return Math.min(2400, Math.max(1100, Math.floor(w * 0.46)));
}

const el = {
  pasta: document.getElementById("arqPasta"),
  avisoMarcas: document.getElementById("avisoMarcas"),
  selecaoPanel: document.getElementById("selecaoPanel"),
  gradeImagens: document.getElementById("gradeImagens"),
  contadorGrade: document.getElementById("contadorGrade"),
  btnTodas: document.getElementById("btnTodas"),
  btnNenhuma: document.getElementById("btnNenhuma"),
  btnContinuarSelecao: document.getElementById("btnContinuarSelecao"),
  previewZone: document.getElementById("previewZone"),
  counter: document.getElementById("counter"),
  filename: document.getElementById("filename"),
  canvasBranca: document.getElementById("canvasBranca"),
  canvasPreta: document.getElementById("canvasPreta"),
  optBranca: document.getElementById("optBranca"),
  optPreta: document.getElementById("optPreta"),
  melhorarQualidade: document.getElementById("melhorarQualidade"),
  aplicarRestantes: document.getElementById("aplicarRestantes"),
  btnReescolher: document.getElementById("btnReescolher"),
  btnVoltar: document.getElementById("btnVoltar"),
  btnPular: document.getElementById("btnPular"),
  btnDownload: document.getElementById("btnDownload"),
  finishPanel: document.getElementById("finishPanel"),
  exportProgress: document.getElementById("exportProgress"),
  exportText: document.getElementById("exportText"),
  erro: document.getElementById("erro"),
};

/** @type {HTMLImageElement | null} */
let imgBranca = null;
/** @type {HTMLImageElement | null} */
let imgPreta = null;

/** Arquivos válidos da pasta (ordenados). */
let candidatos = [];
/** Índices em `candidatos` que o usuário marcou. */
let selecionados = new Set();

/** @type {File[]} */
let fila = [];
/** @type {('branca' | 'preta' | null)[]} */
let escolhas = [];
let indice = 0;

function extensaoValida(nome) {
  const n = nome.toLowerCase();
  return EXTENSOES.some((e) => n.endsWith(e));
}

function carregarImagemDeArquivo(arquivo) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(arquivo);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Falha ao carregar imagem"));
    };
    img.src = url;
  });
}

async function carregarMarcaDeUrl(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("marca inválida"));
    img.src = url;
  });
}

function base64ParaDataUrl(valor) {
  const s = String(valor ?? "").trim();
  if (!s) {
    throw new Error("Base64 vazio");
  }
  if (s.startsWith("data:")) {
    return s;
  }
  return `data:image/png;base64,${s}`;
}

/**
 * @param {Record<string, unknown>} raw
 */
async function aplicarMarcasDoJson(raw) {
  const b = raw.branca;
  const p = raw.preta;
  if (typeof b !== "string" || typeof p !== "string") {
    throw new Error('Use "branca" e "preta" como strings no objeto.');
  }
  const urlB = base64ParaDataUrl(b);
  const urlP = base64ParaDataUrl(p);
  const [imgB, imgP] = await Promise.all([
    carregarMarcaDeUrl(urlB),
    carregarMarcaDeUrl(urlP),
  ]);
  imgBranca = imgB;
  imgPreta = imgP;
}

function medirMarca(baseW, baseH, marca, margemPx = MARGEM) {
  const larguraMarca = Math.round(baseW * LARGURA_FRACAO);
  const alturaMarca = Math.round(
    marca.naturalHeight * (larguraMarca / marca.naturalWidth),
  );
  const x = baseW - larguraMarca - margemPx;
  const y = baseH - alturaMarca - margemPx;
  return { larguraMarca, alturaMarca, x, y };
}

function aplicarNitidez(ctx, largura, altura) {
  const tamanhoBloco = 128;
  const intensidade = 0.35;
  let linhaAnteriorOriginal = null;

  for (let y = 0; y < altura; y += tamanhoBloco) {
    const linhas = Math.min(tamanhoBloco, altura - y);
    const temMargemSuperior = y > 0;
    const temMargemInferior = y + linhas < altura;
    const inicioLeitura = Math.max(0, y - 1);
    const inicioCentro = temMargemSuperior ? 1 : 0;
    const alturaLeitura =
      linhas + Number(temMargemSuperior) + Number(temMargemInferior);
    const imagem = ctx.getImageData(0, inicioLeitura, largura, alturaLeitura);

    if (linhaAnteriorOriginal) {
      imagem.data.set(linhaAnteriorOriginal, 0);
    }

    const original = new Uint8ClampedArray(imagem.data);
    const bytesPorLinha = largura * 4;
    const ultimaLinhaCentro = inicioCentro + linhas - 1;
    const inicioUltimaLinha = ultimaLinhaCentro * bytesPorLinha;
    linhaAnteriorOriginal = original.slice(
      inicioUltimaLinha,
      inicioUltimaLinha + bytesPorLinha,
    );

    for (let linha = inicioCentro; linha < inicioCentro + linhas; linha++) {
      const linhaCima = Math.max(0, linha - 1) * bytesPorLinha;
      const linhaAtual = linha * bytesPorLinha;
      const linhaBaixo = Math.min(alturaLeitura - 1, linha + 1) * bytesPorLinha;

      for (let x = 0; x < largura; x++) {
        const pixel = linhaAtual + x * 4;
        const pixelEsquerda = linhaAtual + Math.max(0, x - 1) * 4;
        const pixelDireita = linhaAtual + Math.min(largura - 1, x + 1) * 4;

        for (let canal = 0; canal < 3; canal++) {
          const centro = original[pixel + canal];
          const mediaVizinhos =
            (original[linhaCima + x * 4 + canal] +
              original[linhaBaixo + x * 4 + canal] +
              original[pixelEsquerda + canal] +
              original[pixelDireita + canal]) /
            4;
          imagem.data[pixel + canal] =
            centro + intensidade * (centro - mediaVizinhos);
        }
      }
    }

    ctx.putImageData(
      imagem,
      0,
      inicioLeitura,
      0,
      inicioCentro,
      largura,
      linhas,
    );
  }
}

function desenharComMarca(base, marca, canvas) {
  const w = base.naturalWidth;
  const h = base.naturalHeight;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", {
    willReadFrequently: el.melhorarQualidade.checked,
  });
  if (!ctx) {
    return;
  }
  ctx.drawImage(base, 0, 0);
  if (el.melhorarQualidade.checked) {
    aplicarNitidez(ctx, w, h);
  }
  const { larguraMarca, alturaMarca, x, y } = medirMarca(w, h, marca, MARGEM);
  ctx.drawImage(
    marca,
    0,
    0,
    marca.naturalWidth,
    marca.naturalHeight,
    x,
    y,
    larguraMarca,
    alturaMarca,
  );
}

async function previewDuplo(blob) {
  if (!imgBranca || !imgPreta) {
    return;
  }

  const img = await blobParaImagem(blob);
  const nw = img.naturalWidth;
  const nh = img.naturalHeight;
  const maior = Math.max(nw, nh);
  const lim = tamanhoPreviewComparador();
  const escala = maior > lim ? lim / maior : 1;
  const pw = Math.max(1, Math.round(nw * escala));
  const ph = Math.max(1, Math.round(nh * escala));
  const margemPrev = Math.max(1, Math.round(MARGEM * escala));

  function desenhar(marca, canvas) {
    canvas.width = pw;
    canvas.height = ph;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return;
    }
    ctx.drawImage(img, 0, 0, pw, ph);
    const m = medirMarca(pw, ph, marca, margemPrev);
    ctx.drawImage(
      marca,
      0,
      0,
      marca.naturalWidth,
      marca.naturalHeight,
      m.x,
      m.y,
      m.larguraMarca,
      m.alturaMarca,
    );
  }

  desenhar(imgBranca, el.canvasBranca);
  desenhar(imgPreta, el.canvasPreta);
}

function blobParaImagem(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("decode"));
    };
    img.src = url;
  });
}

async function arquivoParaMiniatura(file) {
  try {
    const b = await createImageBitmap(file, {
      resizeWidth: THUMB_MAX,
      resizeHeight: THUMB_MAX,
      resizeQuality: "low",
    });
    const c = document.createElement("canvas");
    c.width = b.width;
    c.height = b.height;
    const ctx = c.getContext("2d");
    if (ctx) {
      ctx.drawImage(b, 0, 0);
    }
    b.close();
    return c;
  } catch {
    const c = document.createElement("canvas");
    c.width = THUMB_MAX;
    c.height = THUMB_MAX;
    const ctx = c.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#1f2937";
      ctx.fillRect(0, 0, THUMB_MAX, THUMB_MAX);
    }
    return c;
  }
}

function atualizarUIselecao() {
  el.contadorGrade.textContent = `${selecionados.size} · ${candidatos.length} fotos`;
  el.btnContinuarSelecao.disabled = selecionados.size === 0;
  for (const card of el.gradeImagens.querySelectorAll(".thumb-card")) {
    const i = Number(card.dataset.index);
    const on = selecionados.has(i);
    card.classList.toggle("on", on);
    const cb = card.querySelector(".thumb-cb");
    if (cb instanceof HTMLInputElement) {
      cb.checked = on;
    }
  }
}

function definirSelecionado(indice, valor) {
  if (valor) {
    selecionados.add(indice);
  } else {
    selecionados.delete(indice);
  }
  atualizarUIselecao();
}

function alternarSelecionado(indice) {
  if (selecionados.has(indice)) {
    selecionados.delete(indice);
  } else {
    selecionados.add(indice);
  }
  atualizarUIselecao();
}

async function montarGrade() {
  el.gradeImagens.innerHTML = "";

  for (let i = 0; i < candidatos.length; i++) {
    const file = candidatos[i];
    const card = document.createElement("div");
    card.className = "thumb-card";
    card.dataset.index = String(i);

    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.className = "thumb-cb";
    cb.checked = selecionados.has(i);
    cb.addEventListener("click", (ev) => ev.stopPropagation());
    cb.addEventListener("change", () => {
      definirSelecionado(i, cb.checked);
    });

    const canvas = await arquivoParaMiniatura(file);

    const meta = document.createElement("div");
    meta.className = "thumb-meta";
    meta.textContent = file.name;

    card.appendChild(cb);
    card.appendChild(canvas);
    card.appendChild(meta);
    card.addEventListener("click", (ev) => {
      if (ev.target === cb) {
        return;
      }
      alternarSelecionado(i);
    });

    el.gradeImagens.appendChild(card);

    if (i % CHUNKS_THUMB === CHUNKS_THUMB - 1) {
      await new Promise((r) => requestAnimationFrame(r));
    }
  }

  atualizarUIselecao();
}

function mostrarSomenteSelecao() {
  el.selecaoPanel.classList.add("ativo");
  el.previewZone.classList.remove("ativo");
}

function mostrarSomenteComparador() {
  el.selecaoPanel.classList.remove("ativo");
  el.previewZone.classList.add("ativo");
}

async function inicializarMarcas() {
  try {
    await aplicarMarcasDoJson(MARCAS_BASE64_EMBED);
    if (el.avisoMarcas) {
      el.avisoMarcas.textContent = "";
    }
    return true;
  } catch (e) {
    if (el.avisoMarcas) {
      el.avisoMarcas.textContent =
        "Preencha MARCAS_BASE64_EMBED no início do script e salve o arquivo.";
    }
    return false;
  }
}

async function onPastaMudou() {
  el.erro.textContent = "";
  const list = Array.from(el.pasta.files || []);
  candidatos = list
    .filter((f) => extensaoValida(f.name))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));

  selecionados = new Set();
  fila = [];
  escolhas = [];
  indice = 0;
  el.finishPanel.classList.add("escondido");
  el.previewZone.classList.remove("ativo");

  if (!candidatos.length) {
    el.selecaoPanel.classList.remove("ativo");
    el.erro.textContent =
      list.length > 0
        ? "Só entram fotos JPG, PNG ou WebP."
        : "";
    return;
  }

  if (!imgBranca || !imgPreta) {
    el.selecaoPanel.classList.remove("ativo");
    el.erro.textContent =
      "Falta configurar as marcas no início do script.";
    return;
  }

  el.erro.textContent = "";
  el.selecaoPanel.classList.add("ativo");
  await montarGrade();
}

function onTodas() {
  selecionados = new Set(candidatos.map((_, i) => i));
  atualizarUIselecao();
}

function onNenhuma() {
  selecionados = new Set();
  atualizarUIselecao();
}

async function onContinuarSelecao() {
  fila = candidatos.filter((_, i) => selecionados.has(i));
  if (!fila.length) {
    return;
  }
  escolhas = fila.map(() => null);
  indice = 0;
  el.aplicarRestantes.checked = false;
  el.finishPanel.classList.add("escondido");
  mostrarSomenteComparador();
  await mostrarAtual();
}

function onReescolher() {
  escolhas = [];
  indice = 0;
  el.finishPanel.classList.add("escondido");
  el.btnDownload.disabled = true;
  mostrarSomenteSelecao();
}

function nomeSemExt(nome) {
  const i = nome.lastIndexOf(".");
  return i <= 0 ? nome : nome.slice(0, i);
}

async function mostrarAtual() {
  if (indice < 0) {
    indice = 0;
  }
  if (indice >= fila.length) {
    indice = Math.max(0, fila.length - 1);
  }

  const arq = fila[indice];
  if (!arq) {
    return;
  }

  el.counter.textContent = `${indice + 1} / ${fila.length}`;
  el.filename.textContent = arq.name;
  el.btnVoltar.disabled = indice === 0;
  el.btnPular.disabled = indice >= fila.length - 1;

  await previewDuplo(arq);

  if (escolhas[indice]) {
    realcarOpcao(escolhas[indice]);
  } else {
    el.optBranca.style.borderColor = "transparent";
    el.optPreta.style.borderColor = "transparent";
  }
  verificarConclusao();
}

function realcarOpcao(tipo) {
  el.optBranca.style.borderColor =
    tipo === "branca" ? "#22c55e" : "transparent";
  el.optPreta.style.borderColor = tipo === "preta" ? "#22c55e" : "transparent";
}

function avancarAposEscolha() {
  if (el.aplicarRestantes.checked && escolhas[indice]) {
    const v = escolhas[indice];
    for (let i = indice + 1; i < fila.length; i++) {
      escolhas[i] = v;
    }
    indice = fila.length - 1;
    mostrarAtual();
    verificarConclusao();
    return;
  }

  if (indice < fila.length - 1) {
    indice += 1;
    mostrarAtual();
  }
  verificarConclusao();
}

function verificarConclusao() {
  const ok = escolhas.length > 0 && escolhas.every((e) => e !== null);
  el.btnDownload.disabled = !ok;
}

async function escolher(tipo) {
  if (!fila[indice]) {
    return;
  }
  escolhas[indice] = tipo;
  realcarOpcao(tipo);
  verificarConclusao();
  avancarAposEscolha();
}

function voltar() {
  if (indice > 0) {
    indice -= 1;
    mostrarAtual();
  }
}

function pularProxima() {
  if (indice < fila.length - 1) {
    indice += 1;
    mostrarAtual();
  }
}

async function blobJpegComMarca(file, tipo) {
  const marca = tipo === "preta" ? imgPreta : imgBranca;
  if (!marca) {
    return null;
  }
  const img = await carregarImagemDeArquivo(file);
  const canvas = document.createElement("canvas");
  desenharComMarca(img, marca, canvas);
  return new Promise((resolve) =>
    canvas.toBlob((b) => resolve(b), "image/jpeg", JPEG_QUALIDADE),
  );
}

async function exportarZip() {
  if (typeof JSZip === "undefined") {
    el.erro.textContent = "Recarregue a página.";
    return;
  }

  const pendente = escolhas.findIndex((e) => e === null);
  if (pendente >= 0) {
    el.erro.textContent = "Falta escolher clara ou escura em uma das fotos.";
    indice = pendente;
    await mostrarAtual();
    return;
  }

  try {
    el.erro.textContent = "";
    el.finishPanel.classList.remove("escondido");
    el.exportProgress.style.width = "0%";
    el.btnDownload.disabled = true;

    const zip = new JSZip();
    const pasta = zip.folder("marcadas");
    if (!pasta) {
      el.btnDownload.disabled = false;
      return;
    }

    const total = fila.length;
    let concluidas = 0;

    function atualizarBarra() {
      el.exportProgress.style.width = `${(concluidas / total) * 100}%`;
    }

    async function processarIndice(i) {
      const file = fila[i];
      const tipo = escolhas[i];
      const blob = await blobJpegComMarca(file, tipo);
      const nome = `${nomeSemExt(file.name)}_${tipo}.jpg`;
      if (blob) {
        pasta.file(nome, blob);
      }
      concluidas += 1;
      atualizarBarra();
    }

    let proximo = 0;
    async function worker() {
      while (true) {
        const i = proximo;
        proximo += 1;
        if (i >= total) {
          return;
        }
        await processarIndice(i);
      }
    }

    const concorrencia = el.melhorarQualidade.checked
      ? 1
      : EXPORT_CONCORRENCIA;
    const workers = Array.from(
      { length: Math.min(concorrencia, total) },
      () => worker(),
    );
    await Promise.all(workers);

    const zipBlob = await zip.generateAsync({
      type: "blob",
      compression: "STORE",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(zipBlob);
    a.download = "imagens_marcadas.zip";
    a.click();
    URL.revokeObjectURL(a.href);

    el.exportText.textContent = "";
  } catch (err) {
    el.erro.textContent = "Não deu para concluir o arquivo. Tente de novo ou feche outras abas.";
  } finally {
    el.btnDownload.disabled = false;
  }
}
function onKey(ev) {
  if (!el.previewZone.classList.contains("ativo")) {
    return;
  }
  if (ev.target instanceof HTMLInputElement && ev.target.type !== "range") {
    return;
  }
  if (ev.key === "1" || ev.key === "a" || ev.key === "A") {
    ev.preventDefault();
    escolher("branca");
  }
  if (ev.key === "2" || ev.key === "s" || ev.key === "S") {
    ev.preventDefault();
    escolher("preta");
  }
}

el.pasta.addEventListener("change", onPastaMudou);
el.btnTodas.addEventListener("click", onTodas);
el.btnNenhuma.addEventListener("click", onNenhuma);
el.btnContinuarSelecao.addEventListener("click", onContinuarSelecao);
el.btnReescolher.addEventListener("click", onReescolher);

el.optBranca.addEventListener("click", () => escolher("branca"));
el.optPreta.addEventListener("click", () => escolher("preta"));
el.optBranca.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    escolher("branca");
  }
});
el.optPreta.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    escolher("preta");
  }
});

el.btnVoltar.addEventListener("click", voltar);
el.btnPular.addEventListener("click", pularProxima);
el.btnDownload.addEventListener("click", exportarZip);
document.addEventListener("keydown", onKey);

let previewResizeTimer = 0;
window.addEventListener("resize", () => {
  if (!el.previewZone.classList.contains("ativo")) {
    return;
  }
  window.clearTimeout(previewResizeTimer);
  previewResizeTimer = window.setTimeout(() => {
    mostrarAtual();
  }, 150);
});

inicializarMarcas().then(() => {
  if (fila.length && imgBranca && imgPreta) {
    mostrarAtual();
  }
});
