# Same colours as the source tile (histogram-matched), laid out as a
# non-directional, seamless mottle instead of horizontal brush streaks.
import sys
import numpy as np
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
im = np.asarray(Image.open(src).convert("RGB")).astype(np.float32)
h, w, _ = im.shape
rng = np.random.default_rng(7)
fy, fx = np.meshgrid(np.fft.fftfreq(h) * h, np.fft.fftfreq(w) * w, indexing="ij")
f = np.hypot(fx, fy)
def field(scale):  # periodic by construction (filtered in the frequency domain)
    spec = np.fft.fft2(rng.standard_normal((h, w))) * np.exp(-(f / scale) ** 2)
    out = np.real(np.fft.ifft2(spec))
    return out / out.std()
noise = field(3.0) + 0.6 * field(8.0) + 0.25 * field(22.0)
lum = im @ np.array([0.299, 0.587, 0.114], dtype=np.float32)
ordered = im.reshape(-1, 3)[np.argsort(lum.ravel())]
rank = np.argsort(np.argsort(noise.ravel()))
out = ordered[rank].reshape(h, w, 3)
# the luminance sort interleaves hues pixel by pixel; one soft pass (wrapped) settles it
big = np.tile(out, (3, 3, 1))
from PIL import ImageFilter
res = Image.fromarray(big.astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.5)).crop((w, h, 2 * w, 2 * h))
res.save(dst, quality=92)
print(im.reshape(-1, 3).mean(0).round(), np.asarray(res).reshape(-1, 3).mean(0).round())
