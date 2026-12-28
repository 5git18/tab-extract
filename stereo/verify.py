"""Check the five default stereo exports. Requires NumPy and soundfile."""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
import soundfile as sf


HERE = Path(__file__).resolve().parent
LABELS = ['01-lead-guitar', '02-rhythm-guitar', '03-drums', '04-bass', '05-band-mix']
SOURCE = ['intro.wav', 'intro吉他.wav', 'intro鼓组.wav', 'intro贝斯.wav', 'intro人声.wav',
          'intro其他.wav', 'intro萨克斯 & 铜管乐器.wav', 'intro钢琴.wav']


def check(condition, message):
    if not condition:
        raise ValueError(message)


def verify(folder):
    """Compare exact file hashes and check both channels in 24-bit integer space."""
    data = json.loads((HERE / 'measurements.json').read_text(encoding='utf8'))
    ext = '.wav' if (folder / (LABELS[0] + '.wav')).exists() else '.flac'
    total = 0
    for key in LABELS:
        file = folder / (key + ext)
        meta = sf.info(file)
        check((meta.samplerate, meta.channels, meta.frames, meta.subtype) ==
              (48000, 2, 5629952, 'PCM_24'), f'{file} 格式或长度不一致')
        x = sf.read(file, dtype='int32')[0] >> 8
        check(np.any(x[:, 0] != x[:, 1]), f'{file} 左右相同')
        digest = hashlib.sha256(file.read_bytes()).hexdigest()
        match = digest == data['tracks'][key][ext[1:] + 'SHA256']
        if not match and ext == '.flac':
            raise ValueError(f'{file} 与发布的 FLAC 不同')
        db = 10 * np.log10(np.mean((x.astype(np.float64)/8388608)**2, axis=0))
        print(file.name, 'L/R RMS', np.round(db, 2), 'dBFS',
              '校验值匹配' if match else '与默认导出字节不同，请核对参数和运行环境')
        if key == LABELS[-1]:
            delta = np.max(np.abs(total - x))
            check(delta == 0, f'回加误差为 {delta} 个 24 位量化单位')
            print('回加误差为零，两个声道逐样本一致。')
        else:
            total = total + x
    return folder / (LABELS[-1] + ext)


def reference_energy(folder, mix):
    """Measure total energy in bins selected using only the input stems."""
    src = [next(folder.rglob(name)) for name in SOURCE] + [mix]
    ranges = [(0, 10.4), (10.4, 15.244), (15.244, 35), (35, 55), (55, 75),
              (75, 87.8), (95.85, 109), (109, 117.29)]
    hop, size = 512, 2048
    window = np.hanning(size+1)[:-1]
    power = np.zeros(3)
    count = 0
    for start, stop in ranges:
        def spectrum(file):
            x, rate = sf.read(file, start=round(start*48000), stop=round(stop*48000))
            check(rate == 48000 and x.shape[1] == 2, '输入需要 48 kHz 双声道')
            frames = np.lib.stride_tricks.sliding_window_view(x, size, axis=0)[::hop]
            return np.fft.rfft(frames * window, axis=-1)[:, :, 13:214] / 512

        def energy(z):
            return (np.abs(z)**2).sum(axis=1)

        original, g, d, b, voice, other, brass, piano, result = map(spectrum, src)
        rest = sum(energy(z) for z in (g, d, b, other, brass, piano))
        v = energy(voice)
        mask = (v >= 4 * rest) & (v > 10**(-5.5))
        count += int(mask.sum())
        power += [energy(z)[mask].sum() for z in (original, g+d+b, result)]
    check(count > 0 and np.all(power > 0), '没有可用的参照区域')
    print('人声轨占优的时频格', count, '个')
    print('相对原混音、未修正三轨的总能量差', np.round(10*np.log10(power[2]/power[:2]), 2), 'dB')
    print('仅用于对比指定区域，不等同于人声分离质量或整首降噪量。')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='核对项目默认的四轨及合奏')
    parser.add_argument('folder', type=Path, default=HERE, nargs='?', help='FLAC 或 WAV 所在目录')
    parser.add_argument('--source', type=Path, help='可选，附加核对原始录音中人声轨占优的区域')
    args = parser.parse_args()
    output = verify(args.folder)
    if args.source:
        reference_energy(args.source, output)
