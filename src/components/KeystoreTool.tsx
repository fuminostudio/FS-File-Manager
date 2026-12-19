import React, { useEffect, useState } from 'react';
import forge from 'node-forge';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  FolderOpen,
  KeyRound,
  RefreshCw,
  Save,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import { FileNode, StorageVolumeInfo } from '../types/fs';
import { formatBytes } from '../utils/format';
import { InAppFilePickerModal } from './InAppFilePickerModal';

interface KeystorePickerProps {
  nodes: FileNode[];
  nodesById: Record<string, FileNode>;
  volumes: StorageVolumeInfo[];
  onLoadFolder?: (folder: FileNode) => void;
  onNotify: (msg: string) => void;
}

interface KeystoreToolProps {
  onSave: (name: string, blob: Blob) => Promise<void>;
  onNotify: (msg: string) => void;
  pickerBaseProps: KeystorePickerProps;
  incomingFile?: { file: File; seq: number } | null;
}

interface GeneratedResult {
  fileName: string;
  blob: Blob;
  base64: string;
  alias: string;
  password: string;
  sha256Fingerprint: string;
  size: number;
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function arrayBufferToBinaryString(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  const chunkSize = 0x8000;
  let out = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    out += String.fromCharCode(...chunk);
  }
  return out;
}

function randomSerialHex(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  // Ensure positive ASN.1 INTEGER (clear sign bit)
  bytes[0] = (bytes[0] & 0x7f) | 0x01;
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function generateStrongPassword(length = 24): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*-_';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

function formatColonHex(hex: string): string {
  return hex
    .toUpperCase()
    .replace(/(.{2})(?=.)/g, '$1:');
}

export const KeystoreTool: React.FC<KeystoreToolProps> = ({
  onSave,
  onNotify,
  pickerBaseProps,
  incomingFile,
}) => {
  const [mode, setMode] = useState<'generate' | 'encode'>('generate');

  // Generate form state
  const [fileName, setFileName] = useState('release.keystore');
  const [alias, setAlias] = useState('fsfilemanager');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [commonName, setCommonName] = useState('FS File Manager');
  const [org, setOrg] = useState('');
  const [country, setCountry] = useState('US');
  const [validityYears, setValidityYears] = useState(25);
  const [keySize, setKeySize] = useState<2048 | 4096>(2048);
  const [generating, setGenerating] = useState(false);
  const [result, setResult] = useState<GeneratedResult | null>(null);
  const [showResultPass, setShowResultPass] = useState(false);
  const [showFullBase64, setShowFullBase64] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Encode existing keystore state
  const [pickerOpen, setPickerOpen] = useState(false);
  const [encodedName, setEncodedName] = useState<string | null>(null);
  const [encodedSize, setEncodedSize] = useState(0);
  const [encodedBase64, setEncodedBase64] = useState('');
  const [error, setError] = useState<string | null>(null);

  const encodeKeystoreFile = async (file: File) => {
    try {
      setError(null);
      const buf = await file.arrayBuffer();
      const b64 = bytesToBase64(new Uint8Array(buf));
      setMode('encode');
      setEncodedName(file.name);
      setEncodedSize(file.size);
      setEncodedBase64(b64);
      onNotify(`Converted "${file.name}" to Base64`);
    } catch {
      setError('Could not read the selected keystore file.');
    }
  };

  useEffect(() => {
    if (!incomingFile) return;
    void encodeKeystoreFile(incomingFile.file);
  }, [incomingFile?.seq]);

  const copySecret = async (key: string, value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      onNotify(`${label} copied`);
      window.setTimeout(() => {
        setCopiedKey((cur) => (cur === key ? null : cur));
      }, 1800);
    } catch {
      onNotify('Could not copy automatically — select the text manually');
    }
  };

  const handleGenerate = async () => {
    setError(null);
    const cleanAlias = alias.trim().replace(/[^a-zA-Z0-9._-]/g, '');
    if (!cleanAlias) {
      setError('Enter a valid key alias (letters, numbers, dots, underscores, or dashes).');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters for Android/Java keystores.');
      return;
    }
    const cleanName = (fileName.trim() || 'release.keystore').replace(/[^a-zA-Z0-9._-]/g, '_');
    const finalFileName = /\.(keystore|p12|jks|pfx)$/i.test(cleanName)
      ? cleanName
      : `${cleanName}.keystore`;

    setGenerating(true);
    try {
      // Generate RSA keypair using native Web Crypto (fast on mobile & cryptographically strong)
      const cryptoPair = await crypto.subtle.generateKey(
        {
          name: 'RSASSA-PKCS1-v1_5',
          modulusLength: keySize,
          publicExponent: new Uint8Array([1, 0, 1]),
          hash: 'SHA-256',
        },
        true,
        ['sign', 'verify']
      );

      const [pkcs8Buf, spkiBuf] = await Promise.all([
        crypto.subtle.exportKey('pkcs8', cryptoPair.privateKey),
        crypto.subtle.exportKey('spki', cryptoPair.publicKey),
      ]);

      const privAsn1 = forge.asn1.fromDer(arrayBufferToBinaryString(pkcs8Buf));
      const pubAsn1 = forge.asn1.fromDer(arrayBufferToBinaryString(spkiBuf));
      const privateKey = forge.pki.privateKeyFromAsn1(privAsn1);
      const publicKey = forge.pki.publicKeyFromAsn1(pubAsn1);

      const cert = forge.pki.createCertificate();
      cert.publicKey = publicKey;
      cert.serialNumber = randomSerialHex();
      const now = new Date();
      cert.validity.notBefore = new Date(now.getTime() - 60 * 1000);
      const expires = new Date(now);
      const clampedYears = Math.min(50, Math.max(1, Number(validityYears) || 25));
      expires.setFullYear(expires.getFullYear() + clampedYears);
      cert.validity.notAfter = expires;

      const attrs: Array<{ name?: string; shortName?: string; value: string }> = [
        { name: 'commonName', value: commonName.trim() || 'Android Developer' },
      ];
      if (org.trim()) attrs.push({ name: 'organizationName', value: org.trim() });
      const cleanCountry = country.trim().toUpperCase().slice(0, 2);
      if (/^[A-Z]{2}$/.test(cleanCountry)) {
        attrs.push({ shortName: 'C', value: cleanCountry });
      }
      cert.setSubject(attrs);
      cert.setIssuer(attrs);
      cert.setExtensions([
        { name: 'basicConstraints', cA: false },
        { name: 'keyUsage', digitalSignature: true },
        { name: 'subjectKeyIdentifier' },
      ]);
      cert.sign(privateKey, forge.md.sha256.create());

      // Compute SHA-256 fingerprint of certificate DER
      const certDer = forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes();
      const certBytes = new Uint8Array(certDer.length);
      for (let i = 0; i < certDer.length; i++) certBytes[i] = certDer.charCodeAt(i);
      const digestBuf = await crypto.subtle.digest('SHA-256', certBytes);
      const sha256Hex = Array.from(new Uint8Array(digestBuf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');

      // Pack into PKCS#12 keystore (natively supported as .keystore by Java 9–21, Gradle, & apksigner)
      const p12Asn1 = forge.pkcs12.toPkcs12Asn1(privateKey, [cert], password, {
        friendlyName: cleanAlias,
        algorithm: '3des',
      });
      const p12Der = forge.asn1.toDer(p12Asn1).getBytes();
      const p12Bytes = new Uint8Array(p12Der.length);
      for (let i = 0; i < p12Der.length; i++) p12Bytes[i] = p12Der.charCodeAt(i);

      const blob = new Blob([p12Bytes], { type: 'application/x-pkcs12' });
      const base64 = bytesToBase64(p12Bytes);

      setResult({
        fileName: finalFileName,
        blob,
        base64,
        alias: cleanAlias,
        password,
        sha256Fingerprint: formatColonHex(sha256Hex),
        size: p12Bytes.byteLength,
      });
      onNotify(`Generated ${finalFileName}`);
    } catch (e) {
      setError(
        e instanceof Error
          ? `Failed to generate keystore: ${e.message}`
          : 'Failed to generate keystore.'
      );
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-amber-500" />
            <h2 className="font-display text-[16px] font-semibold text-slate-900 dark:text-white">
              Android Keystore &amp; Base64 Tool
            </h2>
          </div>
          <p className="text-[12.5px] text-slate-500 dark:text-slate-400">
            Generate a real PKCS#12 release keystore offline or convert an existing{' '}
            <span className="font-mono">.keystore</span> / <span className="font-mono">.jks</span>{' '}
            file into GitHub Actions secrets.
          </p>
        </div>

        <div className="flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden text-[12px] font-medium shrink-0">
          <button
            type="button"
            onClick={() => {
              setMode('generate');
              setError(null);
            }}
            className={`px-3 py-1.5 transition-colors ${
              mode === 'generate'
                ? 'bg-[#1D6FD8] text-white'
                : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300'
            }`}
          >
            Generate New
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('encode');
              setError(null);
            }}
            className={`px-3 py-1.5 transition-colors ${
              mode === 'encode'
                ? 'bg-[#1D6FD8] text-white'
                : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300'
            }`}
          >
            Convert File
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 text-[12.5px] text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {mode === 'generate' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-[12px] font-semibold text-slate-600 dark:text-slate-300">
                File Name
              </span>
              <input
                type="text"
                value={fileName}
                onChange={(e) => setFileName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl text-[13px] font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[12px] font-semibold text-slate-600 dark:text-slate-300">
                Key Alias
              </span>
              <input
                type="text"
                value={alias}
                onChange={(e) => setAlias(e.target.value)}
                placeholder="fsfilemanager"
                className="w-full px-3 py-2 rounded-xl text-[13px] font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
              />
            </label>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[12px] font-semibold text-slate-600 dark:text-slate-300">
                Keystore &amp; Key Password (min 6 chars)
              </label>
              <button
                type="button"
                onClick={() => {
                  const next = generateStrongPassword(24);
                  setPassword(next);
                  setShowPassword(true);
                }}
                className="inline-flex items-center gap-1 text-[11.5px] font-medium text-blue-600 dark:text-blue-400 hover:underline"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Generate strong password</span>
              </button>
            </div>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter or generate a strong password…"
                className="w-full pl-3 pr-10 py-2 rounded-xl text-[13px] font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="space-y-1">
              <span className="text-[12px] font-semibold text-slate-600 dark:text-slate-300">
                Owner / App Name (CN)
              </span>
              <input
                type="text"
                value={commonName}
                onChange={(e) => setCommonName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl text-[13px] bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[12px] font-semibold text-slate-600 dark:text-slate-300">
                Organization (O, optional)
              </span>
              <input
                type="text"
                value={org}
                onChange={(e) => setOrg(e.target.value)}
                placeholder="Fumino Studio"
                className="w-full px-3 py-2 rounded-xl text-[13px] bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[12px] font-semibold text-slate-600 dark:text-slate-300">
                  Country
                </span>
                <input
                  type="text"
                  maxLength={2}
                  value={country}
                  onChange={(e) => setCountry(e.target.value.toUpperCase())}
                  placeholder="US"
                  className="w-full px-3 py-2 rounded-xl text-[13px] font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[12px] font-semibold text-slate-600 dark:text-slate-300">
                  Years
                </span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={validityYears}
                  onChange={(e) => setValidityYears(Number(e.target.value) || 25)}
                  className="w-full px-3 py-2 rounded-xl text-[13px] font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                />
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2 text-[12px] text-slate-600 dark:text-slate-300">
              <span className="font-semibold">RSA Size:</span>
              {([2048, 4096] as const).map((bits) => (
                <button
                  key={bits}
                  type="button"
                  onClick={() => setKeySize(bits)}
                  className={`px-2.5 py-1 rounded-lg font-mono text-[12px] border ${
                    keySize === bits
                      ? 'border-[#1D6FD8] bg-blue-50 dark:bg-blue-500/20 text-[#1D6FD8] dark:text-blue-300 font-semibold'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {bits}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={generating}
              onClick={() => void handleGenerate()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#1D6FD8] hover:bg-blue-700 disabled:opacity-60 text-white text-[13px] font-semibold"
            >
              <KeyRound className="w-4 h-4" />
              <span>{generating ? 'Generating…' : 'Generate Keystore'}</span>
            </button>
          </div>

          {result && (
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-[13.5px] font-semibold text-slate-900 dark:text-white">
                    {result.fileName}{' '}
                    <span className="font-mono text-[11.5px] font-normal text-slate-500">
                      ({formatBytes(result.size)} · PKCS#12)
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 break-all mt-0.5">
                    SHA-256: {result.sha256Fingerprint}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void onSave(result.fileName, result.blob)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[12.5px] font-semibold shrink-0"
                >
                  <Save className="w-4 h-4" />
                  <span>Save Keystore</span>
                </button>
              </div>

              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 flex items-start gap-2 text-[12px] text-amber-800 dark:text-amber-200">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Back up <strong>{result.fileName}</strong> and your password safely. Never commit
                  the keystore file to GitHub—paste these 4 values into{' '}
                  <strong>Settings → Secrets and variables → Actions</strong>.
                </span>
              </div>

              {(
                [
                  { key: 'ANDROID_KEYSTORE_BASE64', value: result.base64, secret: true, long: true },
                  { key: 'ANDROID_KEYSTORE_PASSWORD', value: result.password, secret: true, long: false },
                  { key: 'ANDROID_KEY_ALIAS', value: result.alias, secret: false, long: false },
                  { key: 'ANDROID_KEY_PASSWORD', value: result.password, secret: true, long: false },
                ] as const
              ).map((item) => (
                <div
                  key={item.key}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11.5px] font-semibold text-slate-700 dark:text-slate-200">
                      {item.key}
                    </span>
                    <div className="flex items-center gap-2">
                      {item.long && (
                        <button
                          type="button"
                          onClick={() => setShowFullBase64((v) => !v)}
                          className="text-[11px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                        >
                          {showFullBase64 ? 'Collapse' : 'Show'}
                        </button>
                      )}
                      {item.secret && !item.long && (
                        <button
                          type="button"
                          onClick={() => setShowResultPass((v) => !v)}
                          className="text-[11px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                        >
                          {showResultPass ? 'Hide' : 'Show'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void copySecret(item.key, item.value, item.key)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1D6FD8] hover:bg-blue-700 text-white text-[11px] font-semibold"
                      >
                        {copiedKey === item.key ? (
                          <>
                            <Check className="w-3 h-3" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                  <div className="font-mono text-[11px] text-slate-600 dark:text-slate-400 break-all">
                    {item.long
                      ? showFullBase64
                        ? item.value
                        : `${item.value.slice(0, 64)}… (${item.value.length} chars, single line)`
                      : item.secret && !showResultPass
                        ? '•'.repeat(Math.min(20, item.value.length))
                        : item.value}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50">
            <div className="space-y-0.5">
              <div className="text-[13px] font-semibold text-slate-800 dark:text-slate-100">
                Select an existing keystore file
              </div>
              <div className="text-[12px] text-slate-500 dark:text-slate-400">
                Supports <span className="font-mono">.keystore</span>,{' '}
                <span className="font-mono">.jks</span>, <span className="font-mono">.p12</span>, or{' '}
                <span className="font-mono">.pfx</span> — processed 100% locally.
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1D6FD8] hover:bg-blue-700 text-white text-[12.5px] font-semibold"
            >
              <FolderOpen className="w-4 h-4" />
              <span>Pick from Storage</span>
            </button>
          </div>

          {encodedBase64 && (
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Upload className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span className="font-mono text-[12px] font-semibold text-slate-800 dark:text-white truncate">
                    {encodedName}
                  </span>
                  <span className="text-[11px] font-mono text-slate-500 shrink-0">
                    ({formatBytes(encodedSize)} → {encodedBase64.length} chars)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void copySecret('encode_b64', encodedBase64, 'ANDROID_KEYSTORE_BASE64')
                  }
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#1D6FD8] hover:bg-blue-700 text-white text-[11.5px] font-semibold"
                >
                  {copiedKey === 'encode_b64' ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy ANDROID_KEYSTORE_BASE64</span>
                    </>
                  )}
                </button>
              </div>
              <textarea
                readOnly
                value={encodedBase64}
                rows={4}
                className="w-full p-2.5 rounded-lg font-mono text-[11px] bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"
              />
            </div>
          )}
        </div>
      )}

      <InAppFilePickerModal
        open={pickerOpen}
        title="Select Keystore File"
        nodes={pickerBaseProps.nodes}
        nodesById={pickerBaseProps.nodesById}
        volumes={pickerBaseProps.volumes}
        acceptExtensions={['keystore', 'jks', 'p12', 'pfx']}
        onLoadFolder={pickerBaseProps.onLoadFolder}
        onSelect={(_node, file) => {
          setPickerOpen(false);
          void encodeKeystoreFile(file);
        }}
        onClose={() => setPickerOpen(false)}
        onNotify={pickerBaseProps.onNotify}
      />
    </div>
  );
};
