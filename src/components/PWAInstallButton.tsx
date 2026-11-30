import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        aria-label="Pasang aplikasi Android ke layar utama"
        className={
          compact
            ? 'min-h-[48px] px-3 py-2 rounded-2xl border border-sky-400/40 bg-sky-500/15 hover:bg-sky-500/25 text-xs sm:text-sm font-medium text-sky-200 flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0'
            : 'w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-sky-400 hover:bg-sky-300 px-4 py-2.5 text-sm font-semibold text-slate-950 transition-colors cursor-pointer'
        }
      >
        <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>Pasang App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          aria-label="Cara pasang di iPhone atau iPad"
          className="min-h-[48px] px-3 py-2 rounded-2xl border border-white/10 bg-[#13161E] hover:bg-[#1B1F2A] text-xs font-medium text-zinc-200 flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Pasang</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
            <div className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#12151C] p-5 text-zinc-100 shadow-2xl space-y-3">
              <h2 className="font-display text-base font-semibold">Pasang di Layar Utama</h2>
              <p className="text-xs text-zinc-300 leading-relaxed">
                Ketuk tombol Bagikan (Share) di Safari, lalu pilih Tambahkan ke Layar Utama agar tampil penuh tanpa bar browser.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full min-h-[44px] rounded-xl bg-sky-400 text-slate-950 text-sm font-semibold cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
