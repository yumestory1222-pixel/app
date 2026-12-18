// 사진·파일에서 제품 이름(검색어) 알아내기.
// - 바코드: 브라우저 내장 BarcodeDetector → Open Food Facts에서 제품명 조회
// - AI 사물 인식: ConvNeXt-Tiny(ImageNet 1000종, Apache-2.0)를 transformers.js로 이 기기 안에서 실행 (처음 한 번 약 28MB 받기)
// - 파일 이름: "IKEA_POANG_chair.stl" → "IKEA POANG chair"
import { TRANSFORMERS_URL } from '../photo3d/depth.js';

const MODEL = 'Xenova/convnext-tiny-224';
let clsPromise = null;

export async function classify(imageUrl, onProgress) {
  clsPromise ??= (async () => {
    const { pipeline, env } = await import(TRANSFORMERS_URL);
    env.allowLocalModels = false;
    const files = new Map();
    return pipeline('image-classification', MODEL, {
      dtype: 'q8',
      progress_callback: (p) => {
        if (p.status === 'progress' && p.total) {
          files.set(p.file, [p.loaded, p.total]);
          let l = 0, t = 0;
          for (const [a, b] of files.values()) { l += a; t += b; }
          onProgress?.(l / t);
        }
      },
    });
  })().catch((e) => { clsPromise = null; throw e; });
  const cls = await clsPromise;
  const out = await cls(imageUrl, { top_k: 5 });
  // "cellular telephone, cellular phone, cellphone" → "cellular telephone"
  return out.map((o) => ({ label: o.label.split(',')[0].trim(), score: o.score }));
}

export async function readBarcodes(blob) {
  if (!('BarcodeDetector' in window)) return [];
  try {
    const det = new window.BarcodeDetector();
    const bmp = await createImageBitmap(blob);
    const codes = await det.detect(bmp);
    bmp.close?.();
    return [...new Set(codes.map((c) => c.rawValue).filter(Boolean))];
  } catch {
    return [];
  }
}

/** 바코드(EAN/UPC) → 제품명. 식품·생활용품 위주 공개 DB라 없을 수 있어요. */
export async function lookupBarcode(code) {
  if (!/^\d{8,14}$/.test(code)) return null;
  try {
    const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=product_name,product_name_ko,brands`);
    const d = await res.json();
    const p = d?.product;
    if (!p) return null;
    const name = p.product_name_ko || p.product_name;
    return name ? [p.brands?.split(',')[0], name].filter(Boolean).join(' ') : null;
  } catch {
    return null;
  }
}

const JUNK = /^(img|image|photo|dsc|dcim|pxl|kakaotalk|screenshot|스크린샷|사진|file|untitled|download|scan|capture|캡처)([\s_-]?\d.*)?$/i;

/** 파일 이름에서 검색어 뽑기. 카메라가 붙인 이름(IMG_1234 등)이면 null */
export function nameFromFile(filename) {
  let s = filename.replace(/\.[^.]+$/, '');
  s = s.replace(/[_+.]+/g, ' ').replace(/\s*[-(]?\s*(copy|복사본|final|최종|v\d+)\s*\)?\s*$/i, '').replace(/\s+/g, ' ').trim();
  if (!s || JUNK.test(s.replace(/\s/g, '')) || /^[\d\s-]+$/.test(s) || /^[0-9a-f-]{16,}$/i.test(s)) return null;
  return s;
}

export const MODEL_EXT = ['glb', 'gltf', 'stl', 'obj', 'ply'];
export const extOf = (name) => (name.split('.').pop() || '').toLowerCase();
