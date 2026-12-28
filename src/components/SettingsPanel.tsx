import {
  Camera,
  Droplet,
  Flame,
  Eye,
  Flag,
  Gamepad2,
  Gauge,
  Keyboard,
  Map as MapIcon,
  Music,
  RotateCcw,
  Settings,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Vibrate,
  Tornado,
  Volleyball,
  Volume2,
  VolumeX,
  Waves,
  Wind,
  X,
} from 'lucide-react';
import type { CameraDistanceMode, HudSnapshot, PerformanceMode, TrackHazardSettings } from '../game/types';

export type SettingsTab = 'visual' | 'audio' | 'controls' | 'hud' | 'track';

export interface HudDisplayPrefs {
  showMinimap: boolean;
  showFps: boolean;
  showSpeedLines: boolean;
}

export const DEFAULT_HUD_DISPLAY_PREFS: HudDisplayPrefs = {
  showMinimap: true,
  showFps: true,
  showSpeedLines: true,
};

interface SettingsPanelProps {
  variant: 'drawer' | 'embedded';
  activeTab: SettingsTab;
  onTabChange: (tab: SettingsTab) => void;
  hud: HudSnapshot;
  hudPrefs: HudDisplayPrefs;
  isTouchDevice: boolean;
  showVirtualControls: boolean;
  onBrightnessChange: (val: number) => void;
  onBrightnessPreviewStart?: () => void;
  onCameraDistanceChange: (mode: CameraDistanceMode) => void;
  onPerformanceModeChange: (mode: PerformanceMode) => void;
  onMusicVolumeChange: (vol: number) => void;
  onSfxVolumeChange: (vol: number) => void;
  onToggleMuted: () => void;
  onGamepadEnabledChange: (enabled: boolean) => void;
  onRumbleEnabledChange: (enabled: boolean) => void;
  onSteeringAssistChange: (enabled: boolean) => void;
  onGamepadSensitivityChange: (val: number) => void;
  onKeyboardSensitivityChange: (val: number) => void;
  onToggleVirtualControls: () => void;
  onHudPrefChange: (key: keyof HudDisplayPrefs, val: boolean) => void;
  onTrackHazardsChange: (patch: Partial<TrackHazardSettings>) => void;
  onResetAll: () => void;
  onClose?: () => void;
}

const TABS: Array<{ id: SettingsTab; label: string; icon: typeof Sun }> = [
  { id: 'visual', label: 'Visual', icon: Sun },
  { id: 'audio', label: 'Áudio', icon: Volume2 },
  { id: 'controls', label: 'Controles', icon: Gamepad2 },
  { id: 'hud', label: 'HUD', icon: Eye },
  { id: 'track', label: 'Pista', icon: Flag },
];

function ToggleRow({
  icon: Icon,
  iconColor,
  label,
  hint,
  checked,
  badgeOn = 'Ligado',
  badgeOff = 'Desligado',
  disabled = false,
  asSwitch = false,
  onToggle,
}: {
  icon: typeof Sun;
  iconColor: string;
  label: string;
  hint?: string;
  checked: boolean;
  badgeOn?: string;
  badgeOff?: string;
  disabled?: boolean;
  asSwitch?: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={disabled}
      {...(asSwitch ? { role: 'switch', 'aria-checked': checked } : { 'aria-pressed': checked })}
      className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl border-2 border-[#0F172A] text-left transition-all ${
        disabled
          ? 'bg-[#172233] text-white/85 cursor-default'
          : checked
            ? 'bg-[#1B2D44] hover:bg-[#223753] text-white cursor-pointer'
            : 'bg-[#111A27] hover:bg-[#192537] text-white/85 cursor-pointer'
      }`}
    >
      <span className="flex items-center gap-2 min-w-0">
        <Icon className={`w-4 h-4 shrink-0 ${iconColor}`} />
        <span className="min-w-0">
          <span className="block text-xs font-display font-extrabold leading-tight truncate">{label}</span>
          {hint && <span className="block text-[11px] font-semibold text-white/70 leading-tight mt-0.5">{hint}</span>}
        </span>
      </span>
      <span
        className={`shrink-0 text-[10px] font-display font-extrabold px-2.5 py-1 rounded-full border-2 border-[#0F172A] whitespace-nowrap ${
          checked
            ? 'bg-[#34D399] text-[#052E16]'
            : 'bg-[#334155] text-white'
        }`}
      >
        {checked ? badgeOn : badgeOff}
      </span>
    </button>
  );
}

export function SettingsPanel({
  variant,
  activeTab,
  onTabChange,
  hud,
  hudPrefs,
  isTouchDevice,
  showVirtualControls,
  onBrightnessChange,
  onBrightnessPreviewStart,
  onCameraDistanceChange,
  onPerformanceModeChange,
  onMusicVolumeChange,
  onSfxVolumeChange,
  onToggleMuted,
  onGamepadEnabledChange,
  onRumbleEnabledChange,
  onSteeringAssistChange,
  onGamepadSensitivityChange,
  onKeyboardSensitivityChange,
  onToggleVirtualControls,
  onHudPrefChange,
  onTrackHazardsChange,
  onResetAll,
  onClose,
}: SettingsPanelProps) {
  const brightnessPct = Math.round((hud.brightness ?? 1) * 100);
  const musicPct = Math.round((hud.musicVolume ?? 0.4) * 100);
  const sfxPct = Math.round((hud.sfxVolume ?? 0.78) * 100);
  const gpSensPct = Math.round((hud.gamepadSensitivity ?? 1) * 100);
  const kbSensPct = Math.round((hud.keyboardSensitivity ?? 1) * 100);
  const activeCameraDistance = hud.cameraDistance ?? 'normal';
  const activePerfMode = hud.performanceMode ?? 'auto';
  const rumbleOn = hud.rumbleEnabled ?? true;
  const assistOn = hud.steeringAssist ?? true;
  const canChangeTrack = !hud.onlineRoom || hud.onlineRoom.hostId === hud.onlineSelfId;

  const content = (
    <div
      className="flex flex-col gap-3"
      onKeyDown={(e) => {
        // O motor cancela o Espaço na janela; sem isto ele não aciona o botão focado.
        if (e.code === 'Space') e.stopPropagation();
      }}
    >
      {/* 5 Compact Category Tabs (ícone sobre o texto: cabem todas no celular) */}
      <div className="flex gap-0.5 p-1 bg-[#0E1624] border-2 border-[#0F172A] rounded-2xl">
        {TABS.map(({ id, label, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onTabChange(id)}
              className={`flex-auto min-w-0 flex flex-col items-center justify-center gap-0.5 px-1 py-1.5 rounded-xl text-[11px] font-display font-extrabold transition-all cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-[#FACC15] text-[#0F172A] border border-[#0F172A] shadow-[0_2px_0_#0F172A]'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: VISUAL & CÂMERA */}
      {activeTab === 'visual' && (
        <div className="flex flex-col gap-3">
          {/* Live Brightness */}
          <div className="bg-[#111A27] border-2 border-[#0F172A] rounded-2xl p-3">
            <div className="flex items-center justify-between text-xs font-display font-extrabold mb-1.5">
              <span className="flex items-center gap-1.5 text-[#FDE68A]">
                <Sun className="w-3.5 h-3.5 shrink-0" />
                Brilho do Jogo
              </span>
              <div className="flex items-center gap-2">
                <span className="font-mono tabular-nums text-white">{brightnessPct}%</span>
                {brightnessPct !== 100 && (
                  <button
                    type="button"
                    onClick={() => onBrightnessChange(1.0)}
                    className="text-[10px] font-display font-extrabold text-[#7DD3FC] hover:underline cursor-pointer"
                  >
                    100%
                  </button>
                )}
              </div>
            </div>
            <input
              type="range"
              min={65}
              max={145}
              step={1}
              value={brightnessPct}
              onPointerDown={() => onBrightnessPreviewStart?.()}
              onTouchStart={() => onBrightnessPreviewStart?.()}
              onChange={(e) => onBrightnessChange(Number(e.target.value) / 100)}
              className="w-full accent-[#FACC15] cursor-pointer h-2.5 rounded-lg"
            />
            <div className="flex justify-between text-[10px] font-semibold text-white/45 mt-0.5">
              <span>Mais escuro</span>
              <span>Padrão</span>
              <span>Mais claro</span>
            </div>
          </div>

          {/* Camera Distance */}
          <div className="bg-[#111A27] border-2 border-[#0F172A] rounded-2xl p-3">
            <div className="flex items-center justify-between text-xs font-display font-extrabold mb-2">
              <span className="flex items-center gap-1.5 text-[#7DD3FC]">
                <Camera className="w-3.5 h-3.5 shrink-0" />
                Distância da Câmera
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'close', label: 'Perto' },
                  { id: 'normal', label: 'Normal' },
                  { id: 'far', label: 'Longe' },
                ] as Array<{ id: CameraDistanceMode; label: string }>
              ).map((opt) => {
                const active = activeCameraDistance === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onCameraDistanceChange(opt.id)}
                    className={`py-2 rounded-xl text-xs font-display font-extrabold border-2 border-[#0F172A] transition-all cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#38BDF8] text-[#0F172A] shadow-[0_2px_0_#0F172A]'
                        : 'bg-[#1D2B3E] text-white/80 hover:text-white hover:bg-[#263850]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Graphics Quality */}
          <div className="bg-[#111A27] border-2 border-[#0F172A] rounded-2xl p-3">
            <div className="flex items-center justify-between text-xs font-display font-extrabold mb-2">
              <span className="flex items-center gap-1.5 text-[#34D399]">
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                Qualidade Gráfica
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'auto', label: 'Auto' },
                  { id: 'high', label: 'Alto' },
                  { id: 'light', label: 'Leve' },
                ] as Array<{ id: PerformanceMode; label: string }>
              ).map((opt) => {
                const active = activePerfMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onPerformanceModeChange(opt.id)}
                    className={`py-2 rounded-xl text-xs font-display font-extrabold border-2 border-[#0F172A] transition-all cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#34D399] text-[#052E16] shadow-[0_2px_0_#0F172A]'
                        : 'bg-[#1D2B3E] text-white/80 hover:text-white hover:bg-[#263850]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: ÁUDIO */}
      {activeTab === 'audio' && (
        <div className="flex flex-col gap-3">
          <div className="bg-[#111A27] border-2 border-[#0F172A] rounded-2xl p-3.5 flex flex-col gap-3.5">
            <div>
              <div className="flex items-center justify-between text-xs font-display font-extrabold mb-1.5">
                <span className="flex items-center gap-1.5 text-[#FDE68A]">
                  <Music className="w-3.5 h-3.5 shrink-0" />
                  Volume da Música
                </span>
                <span className="font-mono tabular-nums text-white">{musicPct}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={musicPct}
                onChange={(e) => onMusicVolumeChange(Number(e.target.value) / 100)}
                className="w-full accent-[#FACC15] cursor-pointer h-2.5 rounded-lg"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs font-display font-extrabold mb-1.5">
                <span className="flex items-center gap-1.5 text-[#7DD3FC]">
                  <Volume2 className="w-3.5 h-3.5 shrink-0" />
                  Volume dos Efeitos (SFX)
                </span>
                <span className="font-mono tabular-nums text-white">{sfxPct}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={sfxPct}
                onChange={(e) => onSfxVolumeChange(Number(e.target.value) / 100)}
                className="w-full accent-[#38BDF8] cursor-pointer h-2.5 rounded-lg"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleMuted}
            aria-pressed={hud.muted}
            className={`w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl border-[2.5px] border-[#0F172A] font-display font-extrabold text-xs shadow-[0_3px_0_#0F172A] active:translate-y-0.5 cursor-pointer transition-all ${
              hud.muted
                ? 'bg-[#EF4444] text-white'
                : 'bg-[#2C3C52] hover:bg-[#3A4F6B] text-white'
            }`}
          >
            {hud.muted ? <VolumeX className="w-4 h-4 shrink-0" /> : <Volume2 className="w-4 h-4 shrink-0" />}
            {hud.muted ? 'Som Silenciado (Clique para Ativar)' : 'Silenciar Tudo (Tecla M)'}
          </button>
        </div>
      )}

      {/* TAB 3: CONTROLES */}
      {activeTab === 'controls' && (
        <div className="flex flex-col gap-2.5">
          {/* Sensitivity Sliders */}
          <div className="bg-[#111A27] border-2 border-[#0F172A] rounded-2xl p-3 flex flex-col gap-3">
            <div>
              <div className="flex items-center justify-between text-xs font-display font-extrabold mb-1">
                <span className="flex items-center gap-1.5 text-[#7DD3FC]">
                  <Gamepad2 className="w-3.5 h-3.5 shrink-0" />
                  Sensibilidade · Controle
                </span>
                <span className="font-mono tabular-nums text-white">{gpSensPct}%</span>
              </div>
              <input
                type="range"
                min={60}
                max={150}
                step={5}
                value={gpSensPct}
                onChange={(e) => onGamepadSensitivityChange(Number(e.target.value) / 100)}
                className="w-full accent-[#38BDF8] cursor-pointer h-2.5 rounded-lg"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs font-display font-extrabold mb-1">
                <span className="flex items-center gap-1.5 text-[#34D399]">
                  <Keyboard className="w-3.5 h-3.5 shrink-0" />
                  Sensibilidade · Teclado (PC)
                </span>
                <span className="font-mono tabular-nums text-white">{kbSensPct}%</span>
              </div>
              <input
                type="range"
                min={60}
                max={150}
                step={5}
                value={kbSensPct}
                onChange={(e) => onKeyboardSensitivityChange(Number(e.target.value) / 100)}
                className="w-full accent-[#34D399] cursor-pointer h-2.5 rounded-lg"
              />
            </div>
          </div>

          <ToggleRow
            icon={ShieldCheck}
            iconColor="text-[#34D399]"
            label="Assistência de Curva e Parede"
            hint="Ajuda suave nas curvas fechadas e desliza sem travar na parede"
            checked={assistOn}
            onToggle={() => onSteeringAssistChange(!assistOn)}
          />

          <ToggleRow
            icon={Gamepad2}
            iconColor="text-[#7DD3FC]"
            label="Suporte a Controle (PS / Xbox)"
            hint={
              !hud.ps5Enabled
                ? 'Leitura de gamepad desativada'
                : hud.gamepadName
                  ? `${hud.gamepadName} conectado`
                  : 'Conecte via USB ou Bluetooth'
            }
            checked={hud.ps5Enabled}
            onToggle={() => onGamepadEnabledChange(!hud.ps5Enabled)}
          />

          <ToggleRow
            icon={Vibrate}
            iconColor="text-[#FACC15]"
            label="Vibração do Controle"
            hint="Feedback tátil em drifts, turbos e impactos"
            checked={rumbleOn}
            onToggle={() => onRumbleEnabledChange(!rumbleOn)}
          />

          <ToggleRow
            icon={Smartphone}
            iconColor="text-[#38BDF8]"
            label="Botões Virtuais na Tela"
            hint={isTouchDevice ? 'Ativo automaticamente no celular/tablet' : 'Mostrar controles touch no PC'}
            checked={showVirtualControls}
            badgeOn={isTouchDevice ? 'Touch Ativo' : 'Ligado'}
            disabled={isTouchDevice}
            onToggle={onToggleVirtualControls}
          />
        </div>
      )}

      {/* TAB 4: HUD */}
      {activeTab === 'hud' && (
        <div className="flex flex-col gap-2.5">
          <ToggleRow
            icon={MapIcon}
            iconColor="text-[#38BDF8]"
            label="Minimapa da Pista"
            hint="Mostra traçado e posição dos pilotos"
            checked={hudPrefs.showMinimap}
            badgeOn="Visível"
            badgeOff="Oculto"
            onToggle={() => onHudPrefChange('showMinimap', !hudPrefs.showMinimap)}
          />

          <ToggleRow
            icon={Gauge}
            iconColor="text-[#34D399]"
            label="Contador de FPS"
            hint="Exibe quadros por segundo no topo"
            checked={hudPrefs.showFps}
            badgeOn="Visível"
            badgeOff="Oculto"
            onToggle={() => onHudPrefChange('showFps', !hudPrefs.showFps)}
          />

          <ToggleRow
            icon={Wind}
            iconColor="text-[#FACC15]"
            label="Linhas de Velocidade"
            hint="Efeito nas bordas da tela ao usar nitro e turbo"
            checked={hudPrefs.showSpeedLines}
            badgeOn="Ativo"
            badgeOff="Desligado"
            onToggle={() => onHudPrefChange('showSpeedLines', !hudPrefs.showSpeedLines)}
          />
        </div>
      )}

      {/* TAB 5: PISTA */}
      {activeTab === 'track' && (
        <div className="flex flex-col gap-2.5">
          <ToggleRow
            icon={Droplet}
            iconColor="text-[#D8B4FE]"
            label="Manchas de Óleo"
            hint="Fazem o kart rodar"
            checked={hud.trackHazards.oil}
            disabled={!canChangeTrack}
            asSwitch
            onToggle={() => onTrackHazardsChange({ oil: !hud.trackHazards.oil })}
          />

          <ToggleRow
            icon={Waves}
            iconColor="text-[#38BDF8]"
            label="Poças de Água"
            hint="Seguram a velocidade e espirram na tela"
            checked={hud.trackHazards.water}
            disabled={!canChangeTrack}
            asSwitch
            onToggle={() => onTrackHazardsChange({ water: !hud.trackHazards.water })}
          />

          <ToggleRow
            icon={Volleyball}
            iconColor="text-[#FB7185]"
            label="Novelos Gigantes"
            hint="Caem do céu e rolam pela pista"
            checked={hud.trackHazards.yarn}
            disabled={!canChangeTrack}
            asSwitch
            onToggle={() => onTrackHazardsChange({ yarn: !hud.trackHazards.yarn })}
          />

          {hud.trackId === 'deserto' && (
            <>
              <ToggleRow
                icon={Tornado}
                iconColor="text-[#FBBF24]"
                label="Tempestade de Areia"
                hint="Tapa a visão, empurra e segura o kart"
                checked={hud.trackHazards.storm}
                disabled={!canChangeTrack}
                asSwitch
                onToggle={() => onTrackHazardsChange({ storm: !hud.trackHazards.storm })}
              />

              <ToggleRow
                icon={Flame}
                iconColor="text-[#FB923C]"
                label="Armadilhas do Deserto"
                hint="Patas da esfinge, pedras, chamas e vento"
                checked={hud.trackHazards.traps}
                disabled={!canChangeTrack}
                asSwitch
                onToggle={() => onTrackHazardsChange({ traps: !hud.trackHazards.traps })}
              />
            </>
          )}

          {(!canChangeTrack || hud.phase !== 'select') && (
            <p className="text-[11px] font-semibold text-[#94A3B8] leading-snug px-1">
              {canChangeTrack
                ? 'A mudança vale a partir da próxima largada.'
                : 'Só o anfitrião da sala muda os perigos.'}
            </p>
          )}
        </div>
      )}

      {/* Footer: Reset All + Done (drawer) */}
      <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
        <button
          type="button"
          onClick={onResetAll}
          className="flex items-center gap-1.5 text-xs font-display font-extrabold text-white/75 hover:text-[#FDE68A] transition-colors cursor-pointer whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5 shrink-0" />
          Restaurar padrão
        </button>

        {variant === 'drawer' && onClose && (
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-xl bg-[#FACC15] hover:brightness-105 text-[#0F172A] border-2 border-[#0F172A] text-xs font-display font-extrabold shadow-[0_2px_0_#0F172A] cursor-pointer whitespace-nowrap"
          >
            Concluir
          </button>
        )}
      </div>
    </div>
  );

  if (variant === 'embedded') {
    return content;
  }

  return (
    <div className="pointer-events-auto fixed top-16 sm:top-20 right-3 sm:right-5 z-30 w-[calc(100vw-24px)] max-w-[356px] max-h-[calc(100dvh-108px)] flex flex-col bg-gradient-to-b from-[#233246]/95 to-[#131D2B]/95 border-[3px] border-[#0F172A] rounded-[22px] p-4 shadow-[0_10px_0_rgba(10,14,24,0.88)] text-white">
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/10 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-[#FACC15] border-2 border-[#0F172A] flex items-center justify-center text-[#0F172A] shrink-0">
            <Settings className="w-4 h-4 stroke-[2.5]" />
          </div>
          <div className="min-w-0">
            <h3 className="font-display font-extrabold text-sm leading-tight text-[#FDE68A] truncate">
              Configurações
            </h3>
            <p className="text-[11px] font-semibold text-[#94A3B8] leading-tight truncate">
              Prévia 3D ao vivo · Sincronizado na pausa
            </p>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar configurações"
            className="w-7 h-7 rounded-full bg-[#334155] hover:bg-[#475569] border-2 border-[#0F172A] flex items-center justify-center text-white shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="mt-3 overflow-y-auto mobile-scroll-y pr-0.5">{content}</div>
    </div>
  );
}
