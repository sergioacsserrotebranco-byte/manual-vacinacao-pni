// Netlify Function: /.netlify/functions/sync-nts
// Baixa e indexa páginas de Notas Técnicas do portal gov.br/saude sem bloqueio de CORS.
// Zero dependências externas (usa fetch nativo do Node 18+).

const ALLOWED_PREFIX = 'https://www.gov.br/saude/';

function decodeEntities(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&ordm;/gi, 'º')
    .replace(/&deg;/gi, '°')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function stripTags(html) {
  return decodeEntities(String(html || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function extractNtRefs(text) {
  if (!text) return [];
  const refs = [];
  const seen = new Set();
  const blockRe = /nota[s]?\s+t[eé]cnica[s]?(?:\s+conjunta[s]?)?[^.;\n]{0,150}/gi;
  let m;
  while ((m = blockRe.exec(text)) !== null) {
    const seg = m[0];
    const numRe = /(?:^|[^0-9/])(?:n[º°o.]?\s*)?(\d{1,4})\s*\/\s*(20\d{2})/gi;
    let nm;
    while ((nm = numRe.exec(seg)) !== null) {
      const key = `${parseInt(nm[1], 10)}/${nm[2]}`;
      if (!seen.has(key)) {
        seen.add(key);
        refs.push(key);
      }
    }
  }
  return refs;
}

function parseGovBrHtml(htmlText) {
  const entries = {};
  const anchorRe = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match;

  while ((match = anchorRe.exec(htmlText)) !== null) {
    const rawHref = decodeEntities(match[1]).trim();
    if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('javascript:')) continue;

    const title = stripTags(match[2]);
    const isNtLink = /nota\s+t[eé]cnica/i.test(title) || /nota-tecnica/i.test(rawHref);
    if (!isNtLink) continue;

    const refs = extractNtRefs(title);
    let primaryKey = refs[0] || null;
    if (!primaryKey) {
      const urlMatch = rawHref.match(/nota-tecnica-(?:conjunta-)?n[oº°-]*(\d{1,4})-(20\d{2})/i);
      if (urlMatch) primaryKey = `${parseInt(urlMatch[1], 10)}/${urlMatch[2]}`;
    }
    if (!primaryKey) continue;

    let fullUrl = rawHref;
    if (rawHref.startsWith('/')) {
      fullUrl = 'https://www.gov.br' + rawHref;
    } else if (!/^https?:\/\//i.test(rawHref)) {
      continue;
    }
    if (!fullUrl.includes('gov.br')) continue;

    // Context window around the link to detect rectification/update mentions
    const startIdx = Math.max(0, match.index - 200);
    const endIdx = Math.min(htmlText.length, match.index + match[0].length + 600);
    const contextText = stripTags(htmlText.slice(startIdx, endIdx));

    const updates = [];
    const updRe = /(?:atualiza|retifica|altera|substitui|revoga)[^.;\n]{0,120}/gi;
    let um;
    while ((um = updRe.exec(contextText)) !== null) {
      for (const sr of extractNtRefs(um[0])) {
        if (sr !== primaryKey && !updates.includes(sr)) {
          updates.push(sr);
        }
      }
    }

    const existing = entries[primaryKey];
    if (!existing || (/cgici/i.test(fullUrl) && !/cgici/i.test(existing.url))) {
      entries[primaryKey] = {
        key: primaryKey,
        title: title || `Nota Técnica nº ${primaryKey}`,
        url: fullUrl,
        updates
      };
    } else if (updates.length > 0) {
      for (const u of updates) {
        if (!existing.updates.includes(u)) existing.updates.push(u);
      }
    }
  }

  return entries;
}

function defaultUrls() {
  const urls = [
    'https://www.gov.br/saude/pt-br/composicao/svsa/pni/notas-tecnicas/2025',
    'https://www.gov.br/saude/pt-br/centrais-de-conteudo/publicacoes/notas-tecnicas/2026'
  ];
  const currentYear = new Date().getFullYear();
  if (currentYear > 2026) {
    urls.push(`https://www.gov.br/saude/pt-br/centrais-de-conteudo/publicacoes/notas-tecnicas/${currentYear}`);
  }
  return urls;
}

exports.handler = async (event) => {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  };

  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers, body: '' };
  }

  let requestedUrls = defaultUrls();
  if (event.httpMethod === 'POST' && event.body) {
    try {
      const body = JSON.parse(event.body);
      if (Array.isArray(body.urls) && body.urls.length > 0) {
        requestedUrls = body.urls.map(u => String(u || '').trim()).filter(Boolean);
      }
    } catch (err) {
      return {
        statusCode: 400,
        headers,
        body: JSON.stringify({ ok: false, error: 'JSON inválido no corpo da requisição.' })
      };
    }
  }

  // Validação estrita de segurança: somente URLs oficiais do portal gov.br/saude
  const safeUrls = requestedUrls.filter(u => u.startsWith(ALLOWED_PREFIX)).slice(0, 6);
  if (safeUrls.length === 0) {
    return {
      statusCode: 400,
      headers,
      body: JSON.stringify({ ok: false, error: 'Nenhuma URL válida de https://www.gov.br/saude/ informada.' })
    };
  }

  const allEntries = {};
  const report = [];

  for (const url of safeUrls) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      const resp = await fetch(url, {
        method: 'GET',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8'
        }
      });
      clearTimeout(timer);

      if (!resp.ok) {
        report.push({ url, ok: false, status: resp.status, count: 0 });
        continue;
      }

      const htmlText = await resp.text();
      const parsed = parseGovBrHtml(htmlText);
      const keys = Object.keys(parsed);
      for (const k of keys) {
        allEntries[k] = parsed[k];
      }
      report.push({ url, ok: true, status: resp.status, count: keys.length });
    } catch (err) {
      report.push({ url, ok: false, status: 0, error: err.message, count: 0 });
    }
  }

  return {
    statusCode: 200,
    headers,
    body: JSON.stringify({
      ok: Object.keys(allEntries).length > 0,
      fetchedAt: new Date().toISOString(),
      total: Object.keys(allEntries).length,
      report,
      entries: allEntries
    })
  };
};
