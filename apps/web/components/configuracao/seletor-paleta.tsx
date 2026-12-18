'use client';

import { useEffect, useRef, useState } from 'react';
import { TEMAS, type TemaId, ehTema } from '../../lib/temas';

type Estado = 'parado' | 'salvando' | 'salvo' | 'erro';

// Janela de Configuração com a escolha da paleta (docs/05-atelie.md, "Estrutura de navegação").
// A paleta troca na hora (`data-theme` no <html>) e é gravada em settings.tema pela API; se a
// gravação falhar, volta para a paleta anterior e avisa. No ATL-79 o botão que abre esta janela
// passa para o rail.
export function SeletorPaleta({ temaInicial }: { temaInicial: TemaId }) {
  const janela = useRef<HTMLDialogElement>(null);
  const [tema, setTema] = useState<TemaId>(temaInicial);
  const [estado, setEstado] = useState<Estado>('parado');

  useEffect(() => {
    document.documentElement.dataset['theme'] = tema;
  }, [tema]);

  async function escolher(novo: TemaId) {
    const anterior = tema;
    setTema(novo);
    setEstado('salvando');
    try {
      const resposta = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tema: novo }),
      });
      if (!resposta.ok) throw new Error(`Status ${resposta.status}`);
      setEstado('salvo');
    } catch {
      setTema(anterior);
      setEstado('erro');
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => janela.current?.showModal()}
        className="inline-flex min-h-11 items-center justify-center rounded-pill border border-muted px-5 text-[15px] font-bold text-text hover:bg-surface-2"
      >
        Configuração
      </button>
      <dialog
        ref={janela}
        aria-labelledby="titulo-config"
        className="m-auto w-[calc(100vw-32px)] max-w-120 rounded-card border border-line bg-surface p-0 text-text backdrop:bg-scrim"
      >
        <div className="p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <span className="block text-xs font-semibold tracking-[0.12em] text-xp uppercase">
                Configuração
              </span>
              <h2 id="titulo-config" className="mt-1 font-title text-2xl font-bold">
                Aparência
              </h2>
            </div>
            <button
              type="button"
              onClick={() => janela.current?.close()}
              aria-label="Fechar a configuração"
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-muted hover:bg-surface-2"
            >
              <span aria-hidden="true">✕</span>
            </button>
          </div>
          <fieldset className="mt-6 min-w-0">
            <legend className="text-sm font-semibold">Paleta</legend>
            <div className="mt-3 grid gap-3">
              {TEMAS.map((t) => (
                <label key={t.id} data-theme={t.id} className="relative block">
                  <input
                    type="radio"
                    name="paleta"
                    value={t.id}
                    checked={tema === t.id}
                    onChange={(e) => {
                      if (ehTema(e.target.value)) void escolher(e.target.value);
                    }}
                    className="peer absolute inset-0 m-0 size-full cursor-pointer opacity-0"
                  />
                  {/* Nome acessível do rádio: texto direto no label. A parte visual abaixo é
                      aria-hidden para o leitor de tela não ler o mesmo nome duas vezes. */}
                  <span className="sr-only">
                    Paleta {t.paleta}, {t.nome}. {t.ideia}.
                  </span>
                  <span
                    aria-hidden="true"
                    className="flex items-center gap-3.5 rounded-item border-2 border-line bg-bg px-4 py-3.5 font-text text-text peer-checked:border-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-text"
                  >
                    <span className="block min-w-0">
                      <b className="block text-[15px]">
                        {t.paleta} · {t.nome}
                      </b>
                      <small className="block text-[13px] text-muted">{t.ideia}</small>
                    </span>
                    <span aria-hidden="true" className="ml-auto flex shrink-0 gap-1">
                      <i className="size-4 rounded-full bg-accent" />
                      <i className="size-4 rounded-full bg-xp" />
                      <i className="size-4 rounded-full bg-surface-2 ring-1 ring-line" />
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <p
            role="status"
            aria-live="polite"
            className={`mt-4 min-h-6 text-sm ${estado === 'erro' ? 'text-bad' : 'text-muted'}`}
          >
            {estado === 'salvando' && 'Salvando…'}
            {estado === 'salvo' && 'Paleta salva. Vale em todos os aparelhos.'}
            {estado === 'erro' &&
              'Não consegui salvar a paleta. A anterior foi mantida; tente de novo.'}
          </p>
        </div>
      </dialog>
    </>
  );
}
