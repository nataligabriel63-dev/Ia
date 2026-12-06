import { Download, FolderArchive, Smartphone, Terminal, X } from 'lucide-react';
import React from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface ApkInstallModalProps {
  open: boolean;
  onClose: () => void;
}

export const ApkInstallModal: React.FC<ApkInstallModalProps> = ({ open, onClose }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="apk-modal-title"
    >
      <div className="w-full max-w-2xl rounded-xl border border-[#242833] bg-[#111318] text-[#F4F5F7]">
        <div className="flex items-center justify-between border-b border-[#242833] px-6 py-4">
          <div className="flex items-center gap-3">
            <FolderArchive className="h-5 w-5 text-blue-500" />
            <h2 id="apk-modal-title" className="text-lg font-semibold">
              Instalação Direta & Pasta APK
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-zinc-400 transition-colors hover:bg-[#181B22] hover:text-white"
            aria-label="Fechar janela"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-6 p-6">
          <div className="rounded-lg border border-[#242833] bg-[#181B22] p-4">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                  <Smartphone className="h-4 w-4 text-blue-500" />
                  <span>Instalar Direto no Celular ou Desktop (PWA)</span>
                </div>
                <p className="text-xs leading-relaxed text-zinc-400">
                  Instala o CineForge Studio em tela cheia na tela inicial do Android sem precisar
                  de loja de aplicativos.
                </p>
              </div>

              {isInstalled ? (
                <span className="shrink-0 whitespace-nowrap text-xs font-medium text-emerald-400">
                  Aplicativo instalado
                </span>
              ) : isInstallable ? (
                <button
                  type="button"
                  onClick={() => void install()}
                  className="shrink-0 whitespace-nowrap rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500"
                >
                  Instalar Agora
                </button>
              ) : (
                <span className="shrink-0 whitespace-nowrap text-xs text-zinc-400">
                  {isIOS
                    ? 'Safari: Compartilhar → Tela de Início'
                    : 'Chrome Android: Menu ⋮ → Instalar aplicativo'}
                </span>
              )}
            </div>
          </div>

          <div className="space-y-3 rounded-lg border border-[#242833] bg-[#0D0F14] p-4">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-white">
                  Baixar Pasta <span className="font-mono text-blue-400">/APK</span> Completa (.zip)
                </h3>
                <p className="text-xs leading-relaxed text-zinc-400">
                  Contém a estrutura Android pronta (<span className="font-mono">Capacitor</span>,{' '}
                  <span className="font-mono">Bubblewrap TWA</span>, ícones PNG e workflow GitHub
                  Actions) para compilar o arquivo <span className="font-mono">.apk</span>{' '}
                  assinado.
                </p>
              </div>

              <a
                href="/api/apk/download"
                download="CineForge-Studio-APK-Kit.zip"
                className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-[#2F3646] bg-[#181B22] px-4 py-2 text-xs font-semibold text-white transition-colors hover:border-blue-500 hover:bg-[#1F242E]"
              >
                <Download className="h-4 w-4 text-blue-400" />
                Baixar Pasta APK (.zip)
              </a>
            </div>

            <div className="border-t border-[#242833] pt-3">
              <p className="mb-2 text-xs font-medium text-zinc-300">Arquivos incluídos em /APK:</p>
              <div className="grid grid-cols-1 gap-1.5 font-mono text-xs text-zinc-400 sm:grid-cols-2">
                <div>APK/capacitor.config.json</div>
                <div>APK/android-twa/twa-manifest.json</div>
                <div>APK/build-apk.sh</div>
                <div>APK/github-build-apk.yml</div>
                <div>APK/icons/pwa-512x512.png</div>
                <div>APK/README.md</div>
              </div>
            </div>

            <div className="flex items-start gap-2.5 rounded-lg border border-[#242833] bg-[#111318] p-3 text-xs text-zinc-400">
              <Terminal className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
              <div className="space-y-1 leading-relaxed">
                <p>
                  Este ambiente em nuvem não inclui Java JDK / Android SDK para compilar o binário{' '}
                  <span className="font-mono">.apk</span> diretamente aqui. Para gerar o{' '}
                  <span className="font-mono">.apk</span> em qualquer PC com Android SDK, execute{' '}
                  <span className="font-mono text-zinc-200">./APK/build-apk.sh</span> ou ative o
                  workflow <span className="font-mono text-zinc-200">APK/github-build-apk.yml</span>{' '}
                  no GitHub.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
