// Gera dist/atividade.json (usado pelo site) e os cards SVG do README.
//
// Privacidade: o calendário vem da página pública do perfil, lida sem login,
// então traz só a contagem por dia. Commits e linguagens vêm apenas de
// repositórios públicos. Não use aqui um token pessoal: o GITHUB_TOKEN do
// Actions não enxerga seus outros repositórios privados.
import { mkdir, writeFile } from "node:fs/promises";

const usuario = process.env.USUARIO || "AdamsFlorisbal";
const api = "https://api.github.com";
const cabecalhos = { "User-Agent": "perfil-atividade", Accept: "application/vnd.github+json" };
if (process.env.GITHUB_TOKEN) cabecalhos.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

async function buscar(url, opcoes) {
  const r = await fetch(url, opcoes);
  if (!r.ok) throw new Error(`${r.status} em ${url}`);
  return r;
}

async function lerCalendario() {
  const html = await (await buscar(`https://github.com/users/${usuario}/contributions`, {
    headers: { "User-Agent": "perfil-atividade", "Accept-Language": "en" },
  })).text();

  const contagem = new Map();
  for (const [, id, texto] of html.matchAll(/<tool-tip[^>]*\bfor="([^"]+)"[^>]*>([^<]*)/g)) {
    const n = texto.match(/^([\d,]+) contribution/);
    contagem.set(id, n ? Number(n[1].replace(/,/g, "")) : 0);
  }
  const dias = [];
  for (const [td] of html.matchAll(/<td[^>]*\bdata-date="[^>]*>/g)) {
    const attr = (nome) => td.match(new RegExp(`\\b${nome}="([^"]*)"`))?.[1];
    const id = attr("id");
    if (!contagem.has(id)) throw new Error("O formato do calendário do GitHub mudou");
    dias.push([attr("data-date"), contagem.get(id), Number(attr("data-level"))]);
  }
  if (dias.length < 360) throw new Error("O formato do calendário do GitHub mudou");
  return dias.sort((a, b) => a[0].localeCompare(b[0]));
}

async function lerRepositorios() {
  const repos = [];
  for (let pagina = 1; ; pagina++) {
    const lote = await (await buscar(`${api}/users/${usuario}/repos?per_page=100&page=${pagina}`, { headers: cabecalhos })).json();
    repos.push(...lote);
    if (lote.length < 100) return repos.filter((r) => r.private === false);
  }
}

async function lerCommits() {
  const q = encodeURIComponent(`author:${usuario} is:public`);
  const r = await (await buscar(`${api}/search/commits?q=${q}&sort=author-date&order=desc&per_page=50`, { headers: cabecalhos })).json();
  const recentes = r.items
    .filter((c) => c.repository.private === false && c.parents.length < 2)
    .slice(0, 8)
    .map((c) => ({
      repo: c.repository.name,
      mensagem: c.commit.message.split("\n")[0],
      data: c.commit.author.date.slice(0, 10),
      url: c.html_url,
    }));
  return { total: r.total_count, recentes };
}

function maiorSequencia(dias) {
  let atual = 0, maior = 0;
  for (const [, n] of dias) maior = Math.max(maior, (atual = n ? atual + 1 : 0));
  return maior;
}

// ---------- Cards SVG ----------
const cor = { fundo: "#0a0f1c", borda: "#22304f", texto: "#eaf0fb", suave: "#9fb0cf", azul: "#4a88f7", trilho: "#1a2540" };
const esc = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/[\u0000-\u0008\u000b-\u001f]/g, "");
const cortar = (s, n) => { const l = [...s]; return l.length > n ? l.slice(0, n - 1).join("").trimEnd() + "…" : s; };
const numero = (n) => n.toLocaleString("pt-BR");
const plural = (n, um, varios) => `${numero(n)} ${n === 1 ? um : varios}`;
const dataCurta = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", timeZone: "UTC" }).replace(" de ", " ").replace(".", "");

const moldura = (titulo, corpo) => `<svg xmlns="http://www.w3.org/2000/svg" width="410" height="270" viewBox="0 0 410 270" role="img" aria-label="${esc(titulo)}">
<style>text{font-family:-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;fill:${cor.texto}}.s{fill:${cor.suave}}.b{font-weight:600}</style>
<rect x=".5" y=".5" width="409" height="269" rx="14" fill="${cor.fundo}" stroke="${cor.borda}"/>
${corpo}
</svg>
`;

function cardAtividade(d) {
  const semanas = [];
  for (const [data, n] of d.dias) {
    if (!semanas.length || new Date(`${data}T12:00:00Z`).getUTCDay() === 0) semanas.push(0);
    semanas[semanas.length - 1] += n;
  }
  const max = Math.max(1, ...semanas), base = 224, passo = 362 / semanas.length;
  const barras = semanas.map((n, i) => {
    const h = n ? Math.max(4, (n / max) * 86) : 2;
    return `<rect x="${(24 + i * passo).toFixed(1)}" y="${(base - h).toFixed(1)}" width="${(passo - 2).toFixed(1)}" height="${h.toFixed(1)}" rx="1.5" fill="${n ? cor.azul : cor.trilho}"/>`;
  }).join("");
  return moldura(`${numero(d.total)} contribuições nos últimos 12 meses`, `<text x="24" y="66" font-size="46" font-weight="700">${numero(d.total)}</text>
<text x="24" y="90" font-size="14" class="s">contribuições nos últimos 12 meses</text>
<text x="386" y="48" font-size="14" text-anchor="end" class="b">${plural(d.diasAtivos, "dia ativo", "dias ativos")}</text>
<text x="386" y="69" font-size="14" text-anchor="end" class="s">sequência de ${plural(d.maiorSequencia, "dia", "dias")}</text>
${barras}
<text x="24" y="248" font-size="12" class="s">${dataCurta(d.dias[0][0])}</text>
<text x="205" y="248" font-size="12" text-anchor="middle" class="s">por semana, pico de ${numero(max)}</text>
<text x="386" y="248" font-size="12" text-anchor="end" class="s">hoje</text>`);
}

function cardCommits(d) {
  const linhas = d.commits.recentes.slice(0, 4).map((c, i) => {
    const y = 78 + i * 50;
    return `<circle cx="29" cy="${y - 5}" r="4.5" fill="${cor.azul}"/>${i < 3 ? `<path d="M29 ${y + 4}V${y + 36}" stroke="${cor.borda}" stroke-width="2"/>` : ""}
<text x="46" y="${y}" font-size="14" class="b">${esc(cortar(c.mensagem, 44))}</text>
<text x="46" y="${y + 19}" font-size="12.5" class="s">${esc(cortar(c.repo, 32))} · ${dataCurta(c.data)}</text>`;
  }).join("\n");
  return moldura("Últimos commits públicos", `<text x="24" y="42" font-size="17" font-weight="700">Últimos commits públicos</text>
${linhas}`);
}

// ---------- Execução ----------
const [dias, repos, commits] = await Promise.all([lerCalendario(), lerRepositorios(), lerCommits()]);
const linguagens = {};
for (const r of repos) if (!r.fork && r.language) linguagens[r.language] = (linguagens[r.language] || 0) + 1;

const dados = {
  atualizado: new Date().toISOString(),
  total: dias.reduce((s, [, n]) => s + n, 0),
  diasAtivos: dias.filter(([, n]) => n).length,
  maiorSequencia: maiorSequencia(dias),
  repositoriosPublicos: repos.length,
  linguagens: Object.entries(linguagens).sort((a, b) => b[1] - a[1]),
  commits,
  dias,
};

await mkdir("dist", { recursive: true });
await writeFile("dist/atividade.json", JSON.stringify(dados));
await writeFile("dist/atividade.svg", cardAtividade(dados));
await writeFile("dist/commits.svg", cardCommits(dados));
console.log(`${dados.total} contribuições, ${commits.total} commits públicos, ${repos.length} repositórios públicos`);
