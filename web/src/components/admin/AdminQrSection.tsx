import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import type { AdminNetworkAddress } from '../../../../shared/types';
import { GalaCard, GoldButton, InlineAlert } from '../ui/GalaUI';
import { PrinterIcon, QrIcon } from '../ui/Icons';

type WifiSecurity = 'WPA' | 'WEP' | 'nopass';

function escapeWifiValue(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/:/g, '\\:')
    .replace(/"/g, '\\"');
}

export function AdminQrSection({
  addresses,
  port,
  publicUrl,
}: {
  addresses: AdminNetworkAddress[];
  port: number;
  publicUrl?: string;
}) {
  const options = useMemo(() => {
    const list = addresses.map((item) => ({
      value: item.address,
      label: `${item.name} — ${item.address}`,
      url: `http://${item.address}:${port}`,
    }));
    if (publicUrl) {
      list.push({
        value: '__tunnel__',
        label: `Túnel Cloudflare (internet) — ${publicUrl}`,
        url: publicUrl,
      });
    }
    return list;
  }, [addresses, port, publicUrl]);

  const [selectedValue, setSelectedValue] = useState<string>(
    () => options[0]?.value ?? window.location.hostname,
  );
  const [appQrUrl, setAppQrUrl] = useState<string | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);

  const [ssid, setSsid] = useState('');
  const [wifiPassword, setWifiPassword] = useState('');
  const [wifiSecurity, setWifiSecurity] = useState<WifiSecurity>('WPA');
  const [wifiQrUrl, setWifiQrUrl] = useState<string | null>(null);

  useEffect(() => {
    if (options.length > 0 && !options.some((item) => item.value === selectedValue)) {
      setSelectedValue(options[0].value);
    }
  }, [options, selectedValue]);

  const appUrl = useMemo(() => {
    const selected = options.find((item) => item.value === selectedValue);
    if (selected) return selected.url;
    return `http://${selectedValue.trim() || window.location.hostname}:${port}`;
  }, [options, selectedValue, port]);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(appUrl, {
      width: 360,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#110b16', light: '#ffffff' },
    })
      .then((dataUrl) => {
        if (active) {
          setAppQrUrl(dataUrl);
          setQrError(null);
        }
      })
      .catch(() => {
        if (active) setQrError('No se pudo generar el código QR.');
      });
    return () => {
      active = false;
    };
  }, [appUrl]);

  const wifiPayload = useMemo(() => {
    const cleanSsid = ssid.trim();
    if (!cleanSsid) return null;
    if (wifiSecurity === 'nopass') {
      return `WIFI:T:nopass;S:${escapeWifiValue(cleanSsid)};;`;
    }
    return `WIFI:T:${wifiSecurity};S:${escapeWifiValue(cleanSsid)};P:${escapeWifiValue(wifiPassword)};;`;
  }, [ssid, wifiPassword, wifiSecurity]);

  useEffect(() => {
    if (!wifiPayload) {
      setWifiQrUrl(null);
      return;
    }
    let active = true;
    QRCode.toDataURL(wifiPayload, {
      width: 360,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#110b16', light: '#ffffff' },
    })
      .then((dataUrl) => {
        if (active) setWifiQrUrl(dataUrl);
      })
      .catch(() => {
        if (active) setWifiQrUrl(null);
      });
    return () => {
      active = false;
    };
  }, [wifiPayload]);

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-xl font-bold text-gold-bright">QR y red local</h3>
          <p className="text-xs text-sand">
            Los códigos se generan en este navegador. La clave WiFi nunca se envía al servidor.
          </p>
        </div>
        <GoldButton size="sm" onClick={() => window.print()}>
          <PrinterIcon className="h-4 w-4" />
          Imprimir QR
        </GoldButton>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* App QR */}
        <GalaCard highlight className="print-card space-y-4 text-center">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.12em] text-gold-bright">
              <QrIcon className="h-4 w-4" />
              Paso 2 · Abrir la app
            </div>
            <h4 className="font-display text-xl font-bold text-ivory">
              Premiación en la Finca
            </h4>
          </div>

          {options.length > 1 && (
            <div className="no-print text-left">
              <label htmlFor="ip-select" className="mb-1 block text-xs font-semibold text-sand">
                Adaptador / IP local o túnel público
              </label>
              <select
                id="ip-select"
                value={selectedValue}
                onChange={(e) => setSelectedValue(e.target.value)}
                className="min-h-[48px] w-full rounded-xl border border-gold/35 bg-obsidian/80 px-3 text-sm text-ivory"
              >
                {options.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {qrError && <InlineAlert tone="error">{qrError}</InlineAlert>}

          {appQrUrl && (
            <div className="mx-auto inline-block rounded-3xl bg-white p-4 shadow-xl">
              <img src={appQrUrl} alt={`QR para ${appUrl}`} className="h-56 w-56 sm:h-64 sm:w-64" />
            </div>
          )}

          <p className="break-all rounded-xl border border-gold/25 bg-obsidian/65 px-3 py-2 font-mono text-sm font-bold text-gold-bright">
            {appUrl}
          </p>
        </GalaCard>

        {/* WiFi QR */}
        <GalaCard className="print-card space-y-4">
          <div className="text-center space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.12em] text-gold-bright">
              <QrIcon className="h-4 w-4" />
              Paso 1 · Conectarse al WiFi
            </div>
            <h4 className="font-display text-xl font-bold text-ivory">
              Red de la finca
            </h4>
          </div>

          <div className="no-print space-y-3">
            <div>
              <label htmlFor="wifi-ssid" className="mb-1 block text-xs font-semibold text-sand">
                Nombre de la red (SSID)
              </label>
              <input
                id="wifi-ssid"
                type="text"
                value={ssid}
                onChange={(e) => setSsid(e.target.value)}
                placeholder="Ej. FincaPremios"
                className="min-h-[48px] w-full rounded-xl border border-gold/30 bg-obsidian/80 px-3 text-sm text-ivory"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="wifi-sec" className="mb-1 block text-xs font-semibold text-sand">
                  Seguridad
                </label>
                <select
                  id="wifi-sec"
                  value={wifiSecurity}
                  onChange={(e) => setWifiSecurity(e.target.value as WifiSecurity)}
                  className="min-h-[48px] w-full rounded-xl border border-gold/30 bg-obsidian/80 px-3 text-sm text-ivory"
                >
                  <option value="WPA">WPA / WPA2</option>
                  <option value="WEP">WEP</option>
                  <option value="nopass">Sin clave</option>
                </select>
              </div>
              <div>
                <label htmlFor="wifi-pass" className="mb-1 block text-xs font-semibold text-sand">
                  Contraseña
                </label>
                <input
                  id="wifi-pass"
                  type="text"
                  disabled={wifiSecurity === 'nopass'}
                  value={wifiPassword}
                  onChange={(e) => setWifiPassword(e.target.value)}
                  placeholder={wifiSecurity === 'nopass' ? 'No requerida' : 'Clave WiFi'}
                  className="min-h-[48px] w-full rounded-xl border border-gold/30 bg-obsidian/80 px-3 text-sm text-ivory disabled:opacity-45"
                />
              </div>
            </div>
          </div>

          {wifiQrUrl ? (
            <div className="space-y-2 text-center">
              <div className="mx-auto inline-block rounded-3xl bg-white p-4 shadow-xl">
                <img
                  src={wifiQrUrl}
                  alt={`QR para WiFi ${ssid}`}
                  className="h-56 w-56 sm:h-64 sm:w-64"
                />
              </div>
              <p className="text-sm font-bold text-ivory">Red: {ssid}</p>
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-gold/25 bg-obsidian/45 p-8 text-center text-sm text-sand">
              Llena el nombre de la red WiFi para generar el QR imprimible.
            </div>
          )}
        </GalaCard>
      </div>
    </div>
  );
}
