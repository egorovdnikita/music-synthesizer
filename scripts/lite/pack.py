"""Воспроизводимая сборка стартового распознавателя. Для npm run build не нужна."""
from hashlib import sha256
from pathlib import Path
from shutil import copy
from subprocess import run
from tempfile import TemporaryDirectory
from urllib.request import urlopen
import argparse
import struct

import numpy as np
import tflite as tf

HERE = Path(__file__).resolve().parent
SOURCES = {
    'palm_detection_lite': 'e9a4aaddf90dda56a87235303cf00e4c2d3fb28725f68fd88772997dac905c18',
    'hand_landmark_lite': 'd7fde8ac11f8ce03f8663775bfc323f4fc9f2a38062b4f4efa142874ef5b2a48',
}
OP = {v: k for k, v in vars(tf.BuiltinOperator).items() if isinstance(v, int)}
# Первые 64 КиБ оставляем компилятору. Константы до 9 МиБ, далее буферы
# вычислений. Обе сети используют их по очереди и имеют общий вход RGB.
INPUT = 9 * 1024 * 1024
OUTPUT = 8 * 1024 * 1024
LIMIT = 20 * 1024 * 1024


def model_file(cache, name):
    file = cache / (name + '.tflite')
    if not file.exists():
        file.write_bytes(urlopen('https://storage.googleapis.com/mediapipe-assets/' + file.name).read())
    data = file.read_bytes()
    if sha256(data).hexdigest() != SOURCES[name]:
        raise ValueError('Изменилась исходная модель ' + name)
    return tf.Model.GetRootAsModel(data, 0)


class Bundle:
    def __init__(self):
        self.offset = 65536
        self.data = bytearray()
        self.setup = []
        self.code = []

    def weight(self, a, bits=0, method='expand'):
        dest = self.offset
        self.offset += a.size * 4
        assert self.offset < OUTPUT
        src = INPUT + len(self.data)
        if not bits:
            self.setup.append(f'half({src}, {dest}, {a.size})')
            self.data.extend(a.astype('<f2').tobytes())
        else:
            rows, cols = a.shape
            assert rows % 8 == 0 and (method == 'filters' or cols % 8 == 0)
            scale = abs(a).max(axis=1) / (2 ** (bits - 1) - 1)
            q = np.rint(a / np.where(scale == 0, 1, scale)[:, None]).astype('i1')
            self.setup.append(f'{method}({src}, {dest}, {rows}, {cols})')
            self.data.extend(scale.astype('<f4').tobytes())
            self.data.extend(q.tobytes())
        return dest

    def network(self, model, name, bits):
        g = model.Subgraphs(0)
        shapes = [list(map(int, g.Tensors(i).ShapeAsNumpy())) for i in range(g.TensorsLength())]
        ops, params, last = [], {}, {}
        outputs = list(g.OutputsAsNumpy())
        if name == 'joints':
            outputs.pop()  # Координаты в метрах не используются.
        for i in range(g.OperatorsLength()):
            op = g.Operators(i)
            code = OP[model.OperatorCodes(op.OpcodeIndex()).BuiltinCode()]
            args = list(map(int, op.InputsAsNumpy()))
            out = op.Outputs(0)
            if code == 'DEQUANTIZE':
                data = model.Buffers(g.Tensors(args[0]).Buffer()).DataAsNumpy()
                params[out] = np.frombuffer(data, '<f2').reshape(shapes[out]).astype('f4')
                continue
            if name == 'joints' and out == g.Outputs(3):
                continue
            for arg in args:
                last[arg] = len(ops)
            ops.append((code, op, args, out))
        for out in outputs:
            last[out] = len(ops)
        ptr, alive = {}, {}

        def count(j):
            return int(np.prod(shapes[j]))

        def alloc(j):
            size = count(j) * 4
            p = INPUT
            for start, end in sorted(alive.values()):
                if p + size <= start:
                    break
                p = max(p, end)
            assert p + size <= LIMIT
            alive[j] = p, p + size
            ptr[j] = p

        alloc(0)
        lines = [f'export function {name}():void {{']
        for i, (code, op, args, out) in enumerate(ops):
            alive = {j: slot for j, slot in alive.items() if last[j] >= i}
            alloc(out)
            a, dest = ptr[args[0]], ptr[out]
            shape = shapes[args[0]]
            ch = shape[-1]
            n = count(args[0])
            if code in ('CONV_2D', 'DEPTHWISE_CONV_2D', 'FULLY_CONNECTED'):
                w, b = params[args[1]], self.weight(params[args[2]])
                cout = shapes[out][-1]
                if code == 'FULLY_CONNECTED':
                    line = f'head({a},{self.weight(w)},{b},{dest},1,{ch},{cout})'
                else:
                    meta = op.BuiltinOptions()
                    p = tf.Conv2DOptions() if code == 'CONV_2D' else tf.DepthwiseConv2DOptions()
                    p.Init(meta.Bytes, meta.Pos)
                    assert p.FusedActivationFunction() in (0, 3)
                    relu = int(p.FusedActivationFunction() == 3)
                    k, size = w.shape[1], shape[1]
                    if code == 'DEPTHWISE_CONV_2D':
                        addr = self.weight(w.reshape(-1, ch).T, 8, 'filters')
                        line = f'depth({a},{addr},{b},{dest},{size},{ch},{k},{p.StrideW()},{relu})'
                    elif k > 1:
                        line = f'first({a},{self.weight(w.transpose(1,2,3,0))},{b},{dest},{size},{cout},{k},{relu})'
                    elif cout % 8 == 0:
                        addr = self.weight(w.reshape(cout, ch), bits)
                        line = f'point({a},{addr},{b},{dest},{size * size},{ch},{cout},{relu})'
                    else:
                        line = f'head({a},{self.weight(w)},{b},{dest},{size * size},{ch},{cout})'
            elif code == 'PRELU':
                line = f'prelu({a},{self.weight(params[args[1]])},{dest},{n},{ch})'
            elif code == 'ADD':
                line = f'add({a},{ptr[args[1]]},{dest},{n})'
            elif code == 'RESIZE_BILINEAR':
                line = f'resize({a},{dest},{shape[1]},{ch})'
            elif code == 'MAX_POOL_2D':
                line = f'pool({a},{dest},{shape[1]},{ch})'
            elif code == 'PAD':
                assert count(out) == n * 2
                line = f'pad({a},{dest},{n // ch},{ch})'
            elif code == 'MEAN':
                line = f'mean({a},{dest},{n // ch},{ch})'
            elif code == 'LOGISTIC':
                assert n == 1
                # Сигмоиду двух скалярных выходов выполняет fastVision.ts.
                line = f'memory.copy({dest},{a},4)'
            elif code in ('CONCATENATION', 'RESHAPE'):
                end = dest
                for j in args[:1 if code == 'RESHAPE' else 2]:
                    lines.append(f'memory.copy({end},{ptr[j]},{count(j) * 4})')
                    end += count(j) * 4
                assert end - dest == count(out) * 4
                continue
            else:
                raise ValueError(code)
            lines.append(line)
        end = OUTPUT
        for j in outputs:
            lines.append(f'memory.copy({end},{ptr[j]},{count(j) * 4})')
            end += count(j) * 4
        assert end < INPUT
        self.code.extend(lines + ['}'])

    def compile(self, asc, output):
        with TemporaryDirectory() as directory:
            tmp = Path(directory)
            code = [
                'import { first, point, depth } from "./kernels"',
                'import { prelu, add, expand, half, filters, mean, head, pool, pad, resize } from "./ops"',
                f'export const input: i32 = {INPUT}',
                f'export const output: i32 = {OUTPUT}',
                'export function init():void {', *self.setup, '}', *self.code,
            ]
            for source in ['ops.ts', 'kernels.ts']:
                copy(HERE / source, tmp / source)
            (tmp / 'net.ts').write_text('\n'.join(code))
            run([str(asc), 'net.ts', '--runtime', 'stub', '-O3', '--enable', 'simd',
                 '--noAssert', '--initialMemory', str(LIMIT // 65536),
                 '--maximumMemory', str(LIMIT // 65536), '-o', 'net.wasm'], cwd=tmp, check=True)
            wasm = (tmp / 'net.wasm').read_bytes()
            output.write_bytes(struct.pack('<I', len(wasm)) + wasm + self.data)
            print(output, output.stat().st_size, sha256(output.read_bytes()).hexdigest())


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('cache', type=Path)
    parser.add_argument('--output', type=Path, default=HERE.parents[1] / 'public/model/start.bin')
    args = parser.parse_args()
    bundle = Bundle()
    for model, name, bits in zip(SOURCES, ['detect', 'joints'], [7, 8]):
        bundle.network(model_file(args.cache, model), name, bits)
        print(name, len(bundle.data))
    bundle.compile((args.cache / 'node_modules/.bin/asc').absolute(), args.output)
