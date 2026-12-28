import * as THREE from 'three';

/**
 * Sombras lisas. O filtro PCF do three.js gira 5 amostras com ruído por pixel, o que
 * deixa um pontilhado visível nas bordas (ele conta com TAA para sumir, e aqui não há).
 * Troca por uma grade fixa 3x3; cada leitura já é bilinear no hardware.
 *
 * Precisa ser importado antes do primeiro shader compilar.
 */
const NOISY_PCF = /float phi = interleavedGradientNoise\( gl_FragCoord\.xy \) \* PI2;\s*shadow = \([\s\S]*?\) \* 0\.2;/;

const taps: string[] = [];
for (const y of ['-1.0', '0.0', '1.0'])
  for (const x of ['-1.0', '0.0', '1.0'])
    taps.push(`texture( shadowMap, vec3( shadowCoord.xy + vec2( ${x}, ${y} ) * tapStep, shadowCoord.z ) )`);

const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
if (NOISY_PCF.test(chunk)) {
  THREE.ShaderChunk.shadowmap_pars_fragment = chunk.replace(
    NOISY_PCF,
    `vec2 tapStep = radius * 0.5;\n\t\t\t\tshadow = ( ${taps.join(' + ')} ) / 9.0;`
  );
} else {
  console.warn('[sombras] o shader do three.js mudou; usando o filtro padrão.');
}
