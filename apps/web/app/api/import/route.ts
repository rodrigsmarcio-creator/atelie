import { createHash } from 'node:crypto';
import {
  isStorableText,
  parseImportFile,
  runImport,
  saveMarkdown,
  type CheckIssue,
  type Db,
} from '@atelie/db';
import { PedidoRecusado, rota } from '../../../lib/api-erro';
import { decodificar, exigirMesmaOrigem, lerCorpo, lerJson } from '../../../lib/api-pedido';
import { abrirBanco } from '../../../lib/banco';

// Um arquivo por pedido, em multipart, no campo `file`: `.json` da Jane ou `.md` a converter.
export const dynamic = 'force-dynamic';

// HIPÓTESE (D-098): conferir contra o limite da hospedagem no ATL-29.
const MAX_ARQUIVO = 4 * 1024 * 1024;
const FOLGA_MULTIPART = 16 * 1024; // separadores e cabeçalhos em volta do arquivo

// Um formulário de outro site consegue mandar multipart, mas não um cabeçalho próprio.
const CABECALHO = 'x-atelie-import';

// Um arquivo ruim pode ter um problema por campo: a resposta leva os primeiros e o total.
const MAX_PROBLEMAS = 100;
const MAX_TEXTO_PROBLEMA = 500; // a mensagem pode citar um trecho do arquivo

const resumir = (problemas: readonly CheckIssue[]) =>
  problemas.slice(0, MAX_PROBLEMAS).map(({ path, message }) => ({
    path: path.slice(0, MAX_TEXTO_PROBLEMA),
    message: message.slice(0, MAX_TEXTO_PROBLEMA),
  }));

async function lerArquivo(request: Request): Promise<File> {
  exigirMesmaOrigem(request);
  if (request.headers.get(CABECALHO) !== '1') {
    throw new PedidoRecusado(403, 'cabecalho_ausente', `Mande o cabeçalho ${CABECALHO}: 1.`);
  }
  const tipo = request.headers.get('content-type') ?? '';
  if (!tipo.toLowerCase().startsWith('multipart/form-data')) {
    throw new PedidoRecusado(415, 'tipo_invalido', 'Envie o arquivo como multipart/form-data.');
  }
  const corpo = await lerCorpo(request, MAX_ARQUIVO + FOLGA_MULTIPART);
  let campos: [string, FormDataEntryValue][];
  try {
    campos = [...(await new Response(corpo, { headers: { 'content-type': tipo } }).formData())];
  } catch {
    throw new PedidoRecusado(400, 'entrada_invalida', 'Não consegui ler o formulário.');
  }
  const [primeiro] = campos;
  if (campos.length !== 1 || primeiro?.[0] !== 'file' || typeof primeiro[1] === 'string') {
    throw new PedidoRecusado(400, 'entrada_invalida', 'Mande um arquivo só, no campo "file".');
  }
  const arquivo = primeiro[1];
  if (arquivo.size > MAX_ARQUIVO) {
    throw new PedidoRecusado(413, 'pedido_grande', 'O arquivo passa de 4 MB.');
  }
  return arquivo;
}

async function importarJson(db: Db, nome: string, bytes: Uint8Array, texto: string) {
  const lido = parseImportFile(lerJson(texto));
  const resultado = lido.ok
    ? await runImport(db, lido.file, {
        fileName: nome,
        fileHash: createHash('sha256').update(bytes).digest('hex'),
      })
    : { ok: false as const, errors: lido.errors, warnings: [] };
  if (!resultado.ok) {
    const { errors, warnings } = resultado;
    const conflito = 'conflict' in resultado;
    throw new PedidoRecusado(
      conflito ? 409 : 422,
      conflito ? 'conflito' : 'arquivo_recusado',
      'O arquivo foi recusado. Nada foi gravado.',
      {
        issues: resumir(errors),
        issuesTotal: errors.length,
        warnings: resumir(warnings),
        warningsTotal: warnings.length,
      },
    );
  }
  const { summary } = resultado;
  if (summary.type === 'notas_explicacao') {
    const { type, importId, grades, proofs, warnings } = summary;
    return {
      type,
      importId,
      grades,
      proofs,
      warnings: resumir(warnings),
      warningsTotal: warnings.length,
    };
  }
  const { type, importId, subject, program, skills, items, materials, warnings } = summary;
  return {
    type,
    importId,
    subject,
    program,
    skills,
    items,
    materials,
    warnings: resumir(warnings),
    warningsTotal: warnings.length,
  };
}

async function guardarMarkdown(db: Db, nome: string, texto: string) {
  if (!isStorableText(texto)) {
    throw new PedidoRecusado(
      400,
      'texto_invalido',
      'O arquivo tem um caractere que o banco não guarda. Salve em UTF-8 e envie de novo.',
    );
  }
  const resultado = await saveMarkdown(db, nome, texto.replace(/\r\n?/g, '\n'));
  switch (resultado.status) {
    case 'nome_invalido':
      throw new PedidoRecusado(400, 'nome_invalido', `Nome de arquivo: ${resultado.message}.`);
    case 'nome_ambiguo':
      throw new PedidoRecusado(
        409,
        'nome_ambiguo',
        `Mais de um material usa esse nome: ${resultado.paths.join(', ')}. Mande com a pasta.`,
      );
    case 'texto_diferente':
      throw new PedidoRecusado(
        409,
        'texto_diferente',
        `"${resultado.path}" já está guardado com outro texto. Use outro nome.`,
      );
    case 'salvo': {
      const { materialId, title, created } = resultado;
      return { type: 'markdown', materialId, title, created };
    }
  }
}

export function POST(request: Request): Promise<Response> {
  return rota(request, 'POST /api/import', async () => {
    const arquivo = await lerArquivo(request);
    // O macOS manda o acento separado da letra; o nome citado no JSON vem junto.
    const nome = arquivo.name.normalize('NFC');
    const extensao = /\.(json|md)$/i.exec(nome)?.[1]?.toLowerCase();
    if (extensao === undefined) {
      throw new PedidoRecusado(415, 'extensao_invalida', 'Só aceito arquivo .json ou .md.');
    }
    const bytes = new Uint8Array(await arquivo.arrayBuffer());
    const texto = decodificar(bytes);
    if (texto.trim() === '') {
      throw new PedidoRecusado(400, 'arquivo_vazio', 'O arquivo está vazio.');
    }
    const db = await abrirBanco();
    return Response.json(
      extensao === 'json'
        ? await importarJson(db, nome, bytes, texto)
        : await guardarMarkdown(db, nome, texto),
    );
  });
}
