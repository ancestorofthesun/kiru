"""Text layers and their animations."""

import math as _math

TXA_IN = ("none", "typewriter", "fade", "slideup", "pop", "blurin", "flipup", "bounce", "glitch", "scatter", "letterpop", "wordpop", "rise", "slam")
TXA_PICS_IN = ("scatter", "letterpop", "wordpop", "rise", "slam")
TXA_OUT = ("none", "fadeout", "slidedown", "shrink", "blurout", "scatterout")
TXA_LOOP = ("none", "pulse", "flicker", "wave", "glitch", "neon")
TXA_SLIDE = 160.0
TXA_BLUR = 24.0
TXA_PERSP = 1400.0
TXA_SIGMAX = 30.0
TXA_EO = 1 - _math.exp(-6)
TXA_S0, TXA_S1 = 1 / (1 + _math.exp(5)), 1 / (1 + _math.exp(-5))


class FX:
    """A tiny FFmpeg-expression builder: arithmetic on FX objects makes expression text."""
    __slots__ = ("e",)

    def __init__(self, e):
        self.e = e

    @staticmethod
    def s(v):
        return v.e if isinstance(v, FX) else f"({float(v):.9g})"

    def _b(self, o, op, rev=False):
        a, b = (FX.s(o), self.e) if rev else (self.e, FX.s(o))
        return FX(f"({a}{op}{b})")

    def __add__(self, o): return self._b(o, "+")
    def __radd__(self, o): return self._b(o, "+", True)
    def __sub__(self, o): return self._b(o, "-")
    def __rsub__(self, o): return self._b(o, "-", True)
    def __mul__(self, o): return self._b(o, "*")
    def __rmul__(self, o): return self._b(o, "*", True)
    def __truediv__(self, o): return self._b(o, "/")
    def __rtruediv__(self, o): return self._b(o, "/", True)
    def __neg__(self): return FX(f"(-{self.e})")


class _MNum:
    exp, sin, cos, floor = staticmethod(_math.exp), staticmethod(_math.sin), staticmethod(_math.cos), staticmethod(_math.floor)
    abs = staticmethod(abs)
    lt = staticmethod(lambda a, b: 1.0 if a < b else 0.0)

    @staticmethod
    def clip(x, a, b):
        return min(b, max(a, x))


class _MExpr:
    exp = staticmethod(lambda x: FX(f"exp({FX.s(x)})"))
    sin = staticmethod(lambda x: FX(f"sin({FX.s(x)})"))
    cos = staticmethod(lambda x: FX(f"cos({FX.s(x)})"))
    abs = staticmethod(lambda x: FX(f"abs({FX.s(x)})"))
    floor = staticmethod(lambda x: FX(f"floor({FX.s(x)})"))
    clip = staticmethod(lambda x, a, b: FX(f"clip({FX.s(x)},{FX.s(a)},{FX.s(b)})"))
    lt = staticmethod(lambda a, b: FX(f"lt({FX.s(a)},{FX.s(b)})"))
