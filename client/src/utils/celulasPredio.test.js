import { test } from 'node:test';
import assert from 'node:assert/strict';
import { celulasMesmaColuna } from './celulasPredio.js';

const obra = {
  terreo_tipo: 'apartamento',
  terreo_qtd_apto: 2,
  tem_atico: true,
  blocos_pavimentos: [
    { qtd_andares: 2, apto_por_andar: 2 },
    { qtd_andares: 1, apto_por_andar: 1 }
  ]
};

const keys = (modo, origem, edificio = obra) =>
  celulasMesmaColuna(edificio, modo, {}, origem).map(item => item.key);

test('mesma coluna de apartamento alcança térreo e outros blocos sem inventar unidades', () => {
  assert.deepEqual(keys('apartamento', 'apto-b0-a1-0'), [
    'apto-b1-a0-0', 'apto-b0-a1-0', 'apto-b0-a0-0', 'terreo-0'
  ]);
  assert.deepEqual(keys('apartamento', 'terreo-1'), [
    'apto-b0-a1-1', 'apto-b0-a0-1', 'terreo-1'
  ]);
  assert.deepEqual(keys('apartamento', 'apto-b0-a1-0', { ...obra, terreo_tipo: 'estacionamento' }), [
    'apto-b1-a0-0', 'apto-b0-a1-0', 'apto-b0-a0-0'
  ]);
  assert.deepEqual(keys('apartamento', 'terreo-0', { ...obra, terreo_tipo: 'estacionamento' }), ['terreo-0']);
});

test('C, L e E alcançam seus equivalentes, incluindo escada do ático', () => {
  assert.deepEqual(keys('apartamento', 'elevador-terreo'), [
    'elevador-b1-a0', 'elevador-b0-a1', 'elevador-b0-a0', 'elevador-terreo'
  ]);
  assert.deepEqual(keys('apartamento', 'corredor-b0-a0'), [
    'corredor-b1-a0', 'corredor-b0-a1', 'corredor-b0-a0', 'corredor-terreo'
  ]);
  assert.deepEqual(keys('apartamento', 'escada-atico'), [
    'escada-atico', 'escada-b1-a0', 'escada-b0-a1', 'escada-b0-a0', 'escada-terreo'
  ]);
});

test('pavimento, frente e fundo só incluem locais efetivamente desenhados', () => {
  assert.deepEqual(keys('pavimento', 'terreo-grupo'), [
    'pav-b1-a0', 'pav-b0-a1', 'pav-b0-a0', 'terreo-grupo'
  ]);
  assert.deepEqual(keys('frente_fundo', 'terreo-fundo'), [
    'pav-b0-a1-fundo', 'pav-b0-a0-fundo', 'terreo-fundo'
  ]);
  assert.deepEqual(keys('apartamento', 'laje-piso-terreo'), ['laje-piso-terreo']);
});
