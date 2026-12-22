import { decodeUtf8Bytes, inflateRawBase64 } from './inflateRaw.js';
import type { ExtendedMapEpoch, OhgeBasisKind } from './ohgeDecode.js';
import type { RegionalWorldScopeId } from './types.js';

/** Tight 4 KiB-aligned fail-closed output ceiling guarding M64 manifest raw-DEFLATE decoding. */
export const M64_MANIFEST_MAX_INFLATED_BYTES = 86016 as const;

export interface M64ShardManifestEntry {
  readonly shardPath: string;
  readonly subpath: string;
  readonly track: 'track_a' | 'track_b';
  readonly granularity: 'pooled';
  readonly epoch: ExtendedMapEpoch;
  readonly worldScope: RegionalWorldScopeId;
  readonly basisKind: OhgeBasisKind;
  readonly vectorDims: number;
  readonly vectorScale: number;
  readonly rows: number;
  readonly individuals: number;
  readonly effectiveN: number;
  readonly kdeQuarantinedRows: number;
  readonly diasporaRows: number;
  readonly inflatedBytes: number;
  readonly ohgeFileBytes: number;
  readonly compressedBodyBytes: number;
  readonly maxOutputLengthCap: number;
  readonly crc32Compressed: string;
  readonly sha256Inflated: string;
  readonly sha256File: string;
  readonly uniqueDoiCount: number;
}

export interface M64TrackSummary {
  readonly shardCount: number;
  readonly totalRows: number;
  readonly totalIndividuals: number;
  readonly totalEffectiveN: number;
  readonly totalOhgeBytes: number;
  readonly totalInflatedBytes: number;
  readonly uniqueDois: number;
}

export interface M64ShardManifest {
  readonly schemaVersion: string;
  readonly version: string;
  readonly deliveryTier: 'tier1b_pooled';
  readonly totalShards: number;
  readonly totalOhgeBytes: number;
  readonly combinedUniqueDois: number;
  readonly trackA: M64TrackSummary;
  readonly trackB: M64TrackSummary;
  readonly shards: readonly M64ShardManifestEntry[];
}

export interface OhgeShardIntegrityEntry {
  readonly sha256File: string;
  readonly sha256Inflated: string;
  readonly crc32Compressed: string;
  readonly ohgeFileBytes: number;
  readonly inflatedBytes: number;
  readonly maxOutputLengthCap: number;
}

const M64_MANIFEST_Z64 = 'xb3bjmVHsiT2L/XMzuP3C990zkiAIEEjaSS9CELD49ZdGDaLKpI9ag3OvwuRbHaz9lqrKnfmLuqRVczITaZlhLu5udl/ffdj//P8S/0f8+OP7z98/+7bdx/+/Kf5h7/iH/5i8oe/1Pfv1/zxpz/wEzzBu2/e/fUf/9qvfzLmd+//Oj/+7X97Pz+++/bdT+/nR2x//OHDh+/mePfNu58+/FTf/ac/18fx47tv0/7+B//xz3+a//q3n+aP7771iCT/5l3/8Jf2/vs5/vfv3//fP8//8OH9j+++ZcFv3v30sfp//m/efftf3/24j/m3Dz9//9O7byX+ftT/+uG//PjuW4r0v//Bf//9eP/X9+Pn+m6fTvTr9/xv15r9p/d/nf/Tu2/NQp5Yj5+GKcj0Hyet7+qnOX79pJDg/M27n3/zCSn03//+Ef/1Cx/RgfjsIxI7w8lnJEy3J8fjhxQDMzr/kMhoiPDpp2Tmf//ml8/247tv/8+/f8z/uX768/6J7Q//h/rDn0j/8MuP7V9++Dj//P7Hnz58fN//Zf788cMP82mj4t037378uf3wy5c9/csGyC9n/stdZzz/y79+4z/Wu2/e/eljff/zd/Xx/U9/e/ftu39gZ/7woe9v9Zuj3n3z7r98+Pjd+E/9ww/z3bfvfjn53TfvWv34/sf/4f33YyN4rff9fX33xz+R/pF0POO2//Th4394/5f9P1x//ef/1Ou7+e5bBAD45t3H5x+TKH/z7v1vf0Dm8M27+Ql68Mn1m3f/ecz/5ef6WN//tIH7y0+ZLb55N97Xjz98+Fi//BHs8z79IYE64DfPv2r/3fvv/vFzDc14/k344eP88cc5/vXD+Ns//47lm3d/qf/nP/780w8///Q/zu//9NOf/61+2D9yxf1d+8fO9G//+OJ3374DLsjK/X/txz8Xqf0Klv13feJcOHp21ixc1JSb1xiTaFSNpLVmWwMIhY0IRqA1mZPCKfIfZ+7/gHffviNqhDbCkXNoVeu2elIJ9pVTaUxVcagxjWt4UFVWhIGyCQ1+9xvI/v0XyOHfv7kLq3+Z39fbkPrbEx6J033uI1EaeQNSgvgUpAT8hHkO0pdglNDZDhBFBOALiCIk5zlEKczpDKEdgrI3PUNo9wG9gWIbSpF9xWipMGGmYxstaYBZayjhbc0RxmnJ5LFUIuYtQnOOVa0RCq5BxV3CwxVskC+b1Nl4TEDGxPKxCBt2wTZpaIq0E4RS3onQWT/+9Mf68f0bYXo45qF36q+HPxKwCHaDWJQbxKLo83N3htiQFyBWQ46XKhJuVJ4jlmDf42eIZfLzO9UGlfRYZ4i11p36AmzDdE0nBJiWlAk0ppBRw+YCUwpg0MYbTm3UmmQkH+5UrFEkHEMXrej7fo7i1nWu3mSEJaOxtTWBGtOE1RiIM5WGestHIPbHDz//9OcHwfb8rEdi99Pv8EgA6w189VPwXpQD+oJiQCAPqM30C8wm8zliBXZ5fQTsmLbil//aA2CdZwfSEda5rz6zg8paq4cV64rhWWXefGWHSt7AEklJkDnY8BawA3GxGFLQzIoFMDUpW0NXcIn92xBcSjLJNYs9JwnhKJM5ej8BLN+L15/bH3+sP++fwx9rfXzf34rZy/MeitvDd3kkdm+LBaSbm5fO0esvuHQZ9XjnMsnllWtwH35luMCA8xIBLJpbAFJfLTSYBlBvQm6eYa2YeA72QoW2YszZaUVWl2jJdovfruA4Vi1gaDIX9CktKmRpWctYJJiVKgati0oMx1XKyRrV8uzC1TvxW3+Z+8f/49tQe3vKI7H669mPRCjfXq8mNz2XnEOUXlAYhNERo0JxdcUK0cUdi0RxWhWotISgcV4VLKPJUathuKQrz7JsaNTNCwexokNAdCLH9JlosnSYG7sdqgITnzVpeTP31bJY2KKoj2o9c86RK2wKA1tHx6EVXsTax7IsOQEpvuSW7R9++GF+/GP7+OH7/3e+mhf43Cl3o/STw34HbgDgBqaxu6Hf4tQVnuiiiKV8Qd+VlupHtLLoJVyZ83N4hfNbtRGRnZaxcyGmzpqrVnXBIQPFlWs2zEAl04VrhK2hxW0BMKqMIKfUOfwWsM1zrVzKNgIYmGzUZJgVYBXaiDpW5+y7OYO2YNFYZTgV1tA1TgBrcTdgX0cOXJ/xWLA+miAwOLz5t48++pNdPPxCL6lbQ48EgQtf4dTZL2BKIOcozTIgau2UwOLVUXpT2H0RWSxVMFpaWZJaJgpq3OfQzUeprxmlaN06W/QDPSAQi3KG+2jWFDczYYU1VvRefaxZfTXA4VTVlyFWT8Yk9NbR4uxalbtR+tzAvLLV+tJJj0XsP89/KE9wWwj4DWwtnjZxcIbaTXt/CbWC+22/AS3BZifO69XcvwtnoA3Mc0qLg4Ha6c3auRrYsgW1vLHR0CBUbixAib3jIIdFYt6azsDsOTHUGCEA+y1mQaYKZxp0R5PWvMPUFhJgPaV5Z+GliVYi5Dgbj0kwoE2rSHllv3Xzhr+eHPjCQQ+uB74Kr6Vyy8TKzbiASJ/gonxFfsFNy2Z6pAjQPOgKteYYF21Wop7itlgaSM4z3K5Sn+YwR7ROGJVlRjhjyvAi98ZFwdSlNjXVORDdZiCsYexxoGKXN4HsoxWXQ7EFmo2GgGPFCqrBxh1EhLWvya2PPkcXyrlQ1xmxpa+7ax+G3geRW1++c78Ojm9QfFPW8jl8X3Dh0r4lb6DL+6Y+BS6J3ccOUMHmkU4rBIHmq5mbrIbQeDdKQ7vqzG4jkmAusNI5F621gAbb6jwsTIlMblE7MXhixxiwcORAz1ALqOf5FmQPQpwswBiT2XIK9u5DxrJqcTbiwvtB+wB+66UnPhi8X5Xj4lcBmL8MYI9jlWt6xW9p3klvDbCpC06Zg64tCmKQ9ZhtaA0n5lyawFTh0qjhCBkBRsrOWMPXbFC5+kg4NGIycBpG4vAlDXurTklso4EJ6aKRldC0apCSRteRE7Et1ZI4KxfobgC/nuD6/DmPBevXILluKwXE247s1SBF5CPFFXDZismdQ4S1GvYup8VBQJhByxUjdQ2ZEVCWwJ2qhExMuTed2o3KeHiDyZ6ayAqYh+JgdQNF911HrOLB6s7Qo81MXSrMc5I3HASgvbJTUJtqSzPQ/bVF7fuPH77/Y/3p9czWxQF34/LXc74+n0Vx1Lr4rdYFnviKe31Jw+XAWz9z23FlXNcA6VdVQALiafE6fbSYrc7wmbudN9clqWotgoqiho2RYc5aMdxdWu3pqTK1GMqrNWwYZotv8RmDcYg22WUpdvc5INyNQwbSXGKkNlrrGDYzeskaqy1qDjVH0Rk+4x6Avo7JOv3yh4Hz0fwVH+QCePOiI8hTXDABBC+ZCtiJBIuNLqcCGXdOBRbOmSGno6tG0gCGxOyT2TVbE0PF0TjVR1su2iNsrkWGkJBlI1OmcIavddAKjIlUfVMBVtYnA+vKkdhKQ0DmtAXEU4cU4kDsuKKPRUPHID4rTu8C5VuIq88c8jCAfh26Km6b/1sVlj1lvn64ChtXB0ELXYkEEU3ue9cnNiaXOL03WYvJqw02Yehl5kzO1NNsmaQicxXOdAXBzsye0bRUJRkO7RMlA82kajIHMu+b2FuP3rTAeIGuSELk0GpTkbxkeGAf3AE5Xll9/vNZfn2nf33G4173r9LV7xnnp20R3TZG4E9+xU4pvoBR3ZfXEaVhcsmphsYFqarOIqesKuKocT5gpUVNypaMBrOVt+RElCENRu+LNby6EbB32HwqWWPpvYybuB9VLOWzdRpK+8ZVzRIX7iISOhdQR4Tp1QcAsmwid3iZCkusSjmXXcHdd+kj4PogTuqzd+rXAe5tYYo3den+51PIvgCx/CxGPABWL/HqSXe2S4rYB54KrxVXmhjT9C6J2Nvs4TZKe8MUng3Jhs+cNUZSztFniwzoPfqch7nV6OCqMZZLG0xCMkGpRfJaNdANixPGiqlEawBQp9yiFfGybn42Xb0LrA8gpF5w2ONA+1VpKIRXaq3yJVorPc6uUORSkM2ed5JRqmNIl/PZVW4SqPqg0Yf1HoGY1NhHo/IFqk3aUEusLoOr96lz7umUDfZDGyUYfdIYwzQm2IQYi3bHjzh4TwGK255vQXKbHQAlaKsEZ03o9awHe1Ob/3oe6vKIh2H0a7BPeFur8s2VynYpv37JrSqyh1y3fT7jVT9FJHHfZHUrSsv89FblNncR2XlPPCPnqq2drhyUPQbMJI1WQc7LAxtaD2pgRGurA1gPJJTltNmrQ4v0WYiM0oqnrGESVELpqNl6V8KMzOZzJfooR7D1ynbqL+//9LF+ev/h+1ezUFcn3I3Nfxz09XkoPuiqUPRAjlI80RUTtbf8vtjws8WRiWJmvYIo83Njf9rzg8n5HdqmGIH4qRRwkXhoxICsNVdrvEznrBiFWGqpw1aTWL1DB7KsJcVCSxywHfXWnHsGi7KEWlYA02o0Z585Z5daqKOEA/IZ9X3F8q66GsDcgoKzO1TvgunruKjzr38cRB/NRtFtOao3r7rCU1w1US8Q/amfSKkYLqVUlFdSqktVCkLKAjidkzKrYjUb0ifNRAHqIL1GDwWTzeFrH6nkUTj2wgIvbs1Lug1sBypqUou+yfkYNdKHq+NEj+U+sdtQSGx9FBKMEcWFqb31EXvVSvorK9J/guotXNTnTnkcQL+SeOqWjbohoy4A+oKOSY88FMvVWhWF3jnEl84z5+kQvy3uaNBzC0DMOkzMmrXUMK3N2XntOVK4LqzRTWattqSj9lBdB8nUdFsLEkOqYMtRpW2FtIMwYUtz6FoC1rJ6W0sKY1lJxG7uTeuVQ/zfPMuv7+s/c8gDn/ev0c9vEd2ngya71fdfXqAsL9moNji+7apxRZWq0tU69R7knJafi4rHubCvkKMDZzyLPSJrwUpE5GbDbZayT+/YEQbPvR3FYpaBjVeHtQ5cqQd14bUEeQo6ccvlpYNGk8aFuJe0KmmGrWY0CTX7wOYeTjDhtRr/m9vvIVh9EAn1+bv0q6D2sGR9O4LKJ8HXs/uIfsLu5/XqFN+pLemBCiPslDS17nOmzhkooKPSlvUp0gHbVBLWzSiVd02kREJLi9VAc9LKAw2lqzVaVkPZqlp0agU815wttBaSSPIy24Vqeo7VgLDQkaXF6v7K1anfwOwBPNRLTnsgcL8qE3U7QKWbdp/0SS9UUS9R/xsfuaiIKwo16E4GVWkgUz/n+wc+V6PZbQbU6EwBypEjGTt7J8pcezOPu670Cdig1iDvpLbosFC1cV9tTGzRt1rApVvDEGLWWeCV2ak3VQW3ou2bgU1Hx+Xpg99cEryeiro+43Ew/Spk1C06+VY0/RZ+/9mH4paJIr7iSffVdl83tUJmTjvtpnppw9pgWS0683Ihc+GtANUBxq1LES0oQBBJ3xzUZqyaIcaRJ51lpoq8ZujAicl7/aooOqlIYTY3UQ7sgWRL0bimhWHfOipvr2Wi5ng//1rfvZ6IOj/gflz+/ZyvT0Nh+mG97waW7vnEV9DkA4fPx04fgU7kUPh8QV6g0/WChDJVPr09Y5OVfs7jawiLaGBsodWKFokVY6uewrv2am3aGq17zEW7p1oDVX2vPmXLcRCVlmfp5D7a9L0PGBCyOhmPNYeA7jGBiwgObgAETFMHD8rpjHgqh8J7APpKCursyx8GzkcTUIe1KLrpn4if7OI1x5esmPgZeQ/il2tRcScBBUbQFfAUkn1BBxDT6OYbc3tzaW+XLqwZIR2mzNb7Iup9YBl2nROiW9tfeFyLsrYYGaejltcW6ndULTSn1WQbBwlOj9G9w1bxA85Wg3gk0JLXElC/QupN/NP1IQ9D5+/DPr3MIeVF7/kJbb/Fe1fc6J1dUikZn/f1RqYVGVQTt8bDKCSi9abee7ZI697HsO0JBGHDaDP3Kdspbb/3h8uyl8AeIY3pq3vSKpecI5uitJYaI2wQ4+pjreUqXWytpYuCHPy1peY/3uI3NPSXZzzuSf8aTfxBSWq33H0+8YVGj17A3UeeOKCIwaWOVPleHWkkVDXg02X9KgPYoqdaPjHCExvjaDZGM/I2isy2256n7b8akwdPL225hXUH8n6N6lFR4NjWxrLORrolUG0Cp3Abeza6xdLSldfo09oKWU7sfkbeI959eT4Cp4/inT53iX4VxNqX9kTgSeMNflMcJ35TV3BNivuu04y1ZnY6JfNdqLFBD8YBUFOFhAIWrYlIvkK9xECLUJS3b1pOrebNiDgOtecM2mZUtef7Q1FFshquLbuv6jyINtSl49IgSlEE3tIn82CCfqbUk7uw+gjO6cuHPQ6zX1f7RF9TtAd8rALQ89Lbz/nOKdTc226Mp2r94ITFiR1qZUv1nJ0m6XA0d1rhq6Ztv1OlaTWh9ZGRlMh7XcSOTT01UfZtkWaRIF4xPXv25ylXIXqCYS4QTe4o2tlWa11rf7v+Wrb0V6y9gXG6OuJhIP0q/lK34qfnfblPsMn05Pz6CVScuaGI2tWWkzzLR+4qA/pKdshTsT5Am2uWljqKbXvINOBZsnzIs8XuaoUjRlPE0NlBVx8T9l6ezyNAG2Mq8CAoVZRFHQrKViT3gRRVzRYMMiHZoiyVxVB96NJNE5yp8/AlCJ318bu//fEvH8b8+HoN1GcOuRulvz3rd3CYwsMVejtzcnjaNPtpufqS5x/hbFJKflUA6LO18H2TUteuYqfkvaxBMXMM2a6nK/eGPiwDdlWuEHHwvQG1L0GWNF0Sabioqo1VfuLqOzCiZjZvGIUTwUfjIbpWLQ4cvebSXf023EODpTm2ZG93+0KvFet/grHXUVCXRzwUpA+noo5avdub9E1TUT7beVK4avfx2XDqnncei6aKxrnaxK2P8rA5HbddHnF3YtrsFK6921y1774iYMvVt210H7Q9UOaQg1dfTV2NNXUyLRwqMI3dB+m0KaNrdo3BrQEDjKqM1nNFGwNN69mg8jUF6ifIegsb9YWDHgrUr8NKHZbub+9TulQ9v0R3gna8TD2uJk2Odwry24SRrU47f81Wwg3bGNQgibbViJGI82gbmDRl7l09WTloWZvLYwR7ReBohwl+gQDUXszWsXztLq0pIyaAZmpVJst294USzhHCbTuucdZonU6bKbr7xX993//5cx777n+Nrv9Qod7ao/slUF8gfiYJOrlW5XKVVOLOVdK+kyG6n67gP1+T0hK3XJlhbNen2RqXNdFNbHYhbM7csS1QlppdpFcOM5U8PPrKvjJn1oo972yJc67uvBqRqA5drAIsiMa0ACs79D1tna0Xx2tnosfb8FF4fRBX9cXr9asgl24JK7/prZyupSYv2NQ3lKNQiq+FUnwplLpURxth9qiLgnVm4J7Sz5ZNh3ev1culseRobUUt6WFzRFFtZyjiatl8oUc/CFBDS3Tgjp0Ym2UdCcUsS6WZ2ERQ6kPbVAeBnM10ZpORAYOp98dg9wG81QsPfCyGvy5/hV8SpcQTyusr2zxnsPSawcI71/eYBUxOJ1mqnWLFzq7Inlre5hicPYetCAmazWRO1ZYIQ3VCYgE1QG6jx0E0xdsFtXnwtBi2nXy0HLH3hdGWVxra8F29mAzeCqulc06bexPAJr+SwfoEda9nsT57zEMh+7u4pccN0Rr0JBdq/+OmlB49qJ8tIm+5rOtFU7lcNL3ksoB0euNx3oQFqCBCk+QesG1MPJ1ry/Rq+oTV3fcsoXjEMnI0DBHmrjPlsI+y91ZGZxGaY+IcBFNCFFy3OrXvArnt3VWFbfiDmKNLH3M21u6T/NUjrbexWI/hr34v5soPzBXdMqx0IQGwlxic0bM11a0PH9iV4tQA6E7aaq5gXWXnnuiNJ5vvwb5tD12JZt6bIU2ETkuwNUZSE15Re3OvLxqzicDseagCFrXtqS5a22hanZbx4CXcuIEPiAatLcDZDcaWBkZrhdR3mIvP0zUUfzkkXymZegBT9ftwVHSr3M8buVReMagHrZQdJXxgJxbSppfyUo075aXTdpc+87Qc7YwoJMPXlvD1bRm1bfr3Rj5oWhoOgTlHjMDnhB1tHYiJDHm1QyslRjtkyo127cmBZSEkxtuqbzR+XiGdOAifd6alunAB9pnL57luP14OxDcppR7GSv2efBQd/KIP433PJ72alB44KTniU/D4em87z2vPXbwPn4Y77FFPWanBbctMRs4g3TvNvjVTRJjZOcT6oE7BUYB7ga+1javBbn2PmNqhzlRpY442bezvOZftuCowCOJm1bgn52Ibs6NlONb+ZVg8INC0NXytlu/NfNTDmKjfkYM6yEzlBptXxP5LnCCZzqKiAi81pq53upRWtxx0bga91VGSIbEXRrdPoxDFoujIIA6GwSQJk3YGVPbqfW9CM0evRIaTbD5aQz157SF/OU5JWmzL9wAURR2yTfZVq5FBX2ui11pzuWW6vlZ68hjy6bG00+9NOB328m4XnV+fZ/aLsPmwlGdxHSF5r+XeQO82TjufaQa0Y09n0RYpu6dukIWNNOe2HfYnhjTQpssmdIrGvliTt5X+QWYyl/miDO+94RprMKY7G7mQsDWP9JX78xDXEObROHDN9DW72WtlJo9jmR7PL/3/wiwd3MlvZqaUT34h6TtIUPHILAWeBJ/aZW+EBneu4+0do6V4uvBkkcqJe8eprViSscKGeIRhlFtUb70IfKy0KNx50gXdzSBnHNv19NGb2/77bVI6ZiI6zL1fMqCyugfuENVVK2HOxIFdgXynWVvpeltF+gZl1IPYpN+PR/qqZmVwGsZ7aZy/54x3sp3D5h7Wn7Kd1BY3ErTaCx099/6co/EU2mmSTaPNjrkvTppNui0jJEdx1I4H3T5aNeVS6L2BIc9lMUWKY3HR7LzLhk6bQI1eWlKUs43VBGinQLy8Cm1/+KG+n3/H1B/+Mn+qT5OfX04m3XXSpyhtbwuQPiOX9vcf9VP98cP33/3tBqVwA9J/PvR0fOrjhlYixHjKq8mo+pevT/QwObZMhnlpoL/5xqswM1I6TzODmmuKnQKWIXf4wpBquZZh9b0a8pzG20VjX3Zr24vn3lma28BUZ2IaySARPiqj96bdagW2bXQXduNoJHM7+QJl49DI7uZb4zcXVmqTvmonpPC0sxWoxFch9sVc0x3nPBKtJ9zTq7CKfjsGlbzRmkjwk13tQeELxHvMRnJyq/plXDSSXwZG73y803WTYLXWThX8iI1IR/O2g0Nyapc5kV19yl7/NGSyXsUdAYOibQ+U0Ln10jsk53CxeglhrBQcXZT4OcVMZK+ahBkLrqVhUS3mCmm7r4rlI1bTXOM07EFed7Pe1U3de9hD79eLnuqVsIWDRXQcLaKv+n7Kl6AWTtJJED0uxfvopHeidm+U2JynO88ofSued1e+Y3VLw/fmfQfr0SN2cJMALQIbJhM6a9J20JeuiyccfPewN3kWP8vWlawwaVLstmbM2msmWdvexFxCoGyC2E4rIfImLnrqu8evQu0riIBXnfhI/H6WGHgViG/bq5vuSl5tc+In2SXKl6t9dueulG6/895PJ05eXYljDtJRK7qs3ip4+45b06y+JVTlvF30C3Dh5DnWnsY3qNFOFvsiO09UxaEGO0gqdm4vV0MP2HF9CxsO4B31kzCghoc1da4JiC+X930JYK+jBV596kOh+yWa4HV3MH5J+xevV508F8yHu9cuVScId6pOPLKL4Xm5ELmdd7fhKHN3LaXVW4sJIAwFo3ltKM6abU4xbRCGYzZsyRMOY1OKvbi6x1KZOpU2oSB73WoTrc4oA3DNiTFKg/faizKI2t7P0uj4ckLrC3C7iya486xHAvaCNngVTFUPi6lwa9ILF1JqeImHn/CxuBXQqxWqXSHeOeKHHbmrdlokWPPahe9y4wa9NpNPqoyayhOCA1aN/ZzbXsobc8XkMBmL1phxlJ0oAUHO8hmQTn0gwNz6AZcFAg0nE4t1dx7atmWPKprRXlrpZHesUJ0A7CZa9020wefOuhusn8/ofRh1gJB8SOa9TTcj1nzKC2mq80t01eBwYo7qYH41MtjDpouZARnhef4JbxO+lqfLqRnau86xvFdpm5t4Jcmc6NmXkUTzbFbSxYsABb2FZd82ftbs4DjFfdsBKqe0PY/AvmWD2WBUKBuumr1t45UBFiiNdS72su3E1gHylIClVwL3LezB9UmPBe2jGAQ61AEqN5WsMjzllY8vv8CtQiD1hEEQDr1esKKLikD52cP/RCAwZczgPDeeVIk1q2I2Ky4mmyXBrXSbpVUbIGUoO20CCbU2ozB4BTXJbif+aAtSLYwMdCDPtnwYbavVUaPh6nsykbpN+3PolnCvkWtm9UklZ3pqklei9U45yyvOeyxyLyUur8PvYdfq1j4t9enS2O8F9JfiSYGw95Qvg6auCoRLl6qmtnemT4E7G+291cKQvarCQrGDorZMoKbZUDMm9QJfRWy8tllv+vZhQRwH5dUkG+GphWPQzpaCBmtxFFHnGW5tcGdKlOCcvoWwCHttFXXwhHq5guDLT/pbCYQvHPfgIuGh1AEfrKnj5tI1padLwaC+YEvQ6HmQcbBXy8skP4K4ivLb0D0dL2jk3n4+HS8YqA5KwEiNWbMvYgDog4lIcsh2tdINxLYc2jTfDqrDavKkYYc+TDJJas3tpaZrwI5Sj9VWRPkoAK4RUBMYciM2cMnyhrSTrtTkrLZleMul+2AEP4gE+/Ll+1As55c2s1+/vIKueuIadIXf5DtVMWTTk/uppJAta7ivSlLDPlpWoVpNa71FdKopAFusKt5MrQp3coXmsrIxzpKnqsQYBBuKArQ98Vpk6W1t2Wu4xNxeQZGjV3VZO95nda4SlvUmEuEGZw/jwl567oMx/HX4sIOR0I18G+2FWpmThk3PXNc5L7Uyzw/EXSpEaoJ0nmaBKVsW2LdfwAgE07GTT1n7aAtKqrl2wGHKc9tgTtoyRZo74FKtH2xaEtdOadkNGvURktvGlXY+q3QZ2WaLGHMHZOJOTlsu5SGTITuvFvRAKL+VEfv8aY+F7SNZMeGDafDNMtYFJ8b4ksyqOFa8rJdW1ix27yZW34XnyNOyAbptDyHIYdiWTsDosXJEX16bLKPgbQ+YGdFiYswdsTbCYsgntgW/ugpNlZyt2RLrtfWwwtyEzU1hSa9d4/YYGM3bQjWQ2qGA2YxGX3pHrMUJwv6Z4vsmNuzimLsRepkE/DAOzI6DhWff1E/dWlif4KIwkJfkqiHuvueI0mTHS+aW4cK1BfeA9LxEWDm40alvS8cpOCmhxbP/lMxqKIa25dmrqLZzBS4doxrD7IALeCakNExoB70XN+1bJJMlA7aLhiyIPj22Ebb1WthhT+dGSVCjCdtuiDjLErH5aYng9wP1LezX6SEPA+mjOK+Eg7H1rbO1+hNfzL/kJZWr5YkS0RSuCC8TueC7SNTPFTPSZGE7f/J1O0636e7gO4u3cO0xldhzzqmi61g5506XYiCCYpetA6uI7UZ0mOOG9IXiXQUrB2s0dKNpOBdsYUMzWTvuAgwaGyb1nKOkXCqx9G1jhU+jpd/UcX3mqIfB9LEE11HGnTdKGb80CHhJaSp5EqSO19ZXcK/1lbsuIT+9Qtc2DNLeZLfwslyyIyhA5Nh+bG69O6yGpUFZyX3HAma0ORpR/43pwK/0Vl/bfHXHqgzSxpNEBXy5YyiScGkLhgBKCdId1kqNFxUk4FJ9k97gn2/0W3mB65Me9+A/kgOgw9hL4QalkvAEV/YAL7G8VnpeIDhYWdCl8RU6XVlfWT5XDydg7S1jnfdRMfqmRZcRBUQhWxJJt9mqavGkFDEi7AUW4c8+VeS2MpGbzENhSmsPIRajtu4weUoLWDPBxui2hgPmXi7rsVcQu6ZLhfUcUhbdTr2v6JWX6uMg+yAW67OX64PBe4vdm2pV8aV72yeohRPtLGFeBgkg+X3Tg0F7tnvue4ngLAvYdkQPQuk2t+yCe/u2OzRqqWCqDQUby5pj9YodF1MCtQ4VajSqtlYozDVBQllt9mh74bbXVG/LWw0eTLojsmJaG+C604a7wTwTeL8CsA/jr15w5OOA+3VYq/xS4trV6MtfoqHFk73E5xDLi6mt3emBJdit9ZRz33b35CQlKTfmHFxsli6huatL3eaXGml7y8vn88rhLAsfUosPWkSZ0cga7xs0GxSAT+OKXDqqT8sesScWHWurdUAddQHamtot0t80+voH0t7KWF0e9DCgPlS9dZzO3qoMwS9tg/glHi1AJ8uzApfZAgJ0r7Uwpug2+T+9Yr2FN3BjD0vHCRq1X2vUpduRoKvlFgb0Ody2iRBsmwtIKnTohwEt8h4y6DbE6AUgvlT6IkluUW3sr9K04mZYCVHWsEQsTEIc1ngbW/WbsN830VVX59wN0uvE4IcRViqH1MrnnMlP972cn+jKqd1fQliR6omjoMBzCNYFUk0u7lPcxaCc+7W3JI5TYSwv76MU5mAavXjTnIYBPNKgoRTPxpY8BLXDWF25ZeCeyZokHTa9acy5EjXbjhRgK+8WhDuzpcTGwt4WFmy0KqVDqw46InR44z5OkzDiFVh9C2N1fsrjcPoozsr4wKre3qSsl4te8pKbFFOPVIC4X+LTEe68SWUHVeg85f1dSsVDc0xd7MAmQzJsryEUsndp00V4JQDVbIAEmgNW4CbzD9bCoJrhBuE5cqSUzZ10kbMBtIBW5axjzjSppqia7L5l3Sh7/OCPuknfTlp97qzHIfWxtNXh4T8Ysz2xvj4JGP1M/3rFBBjfaYE9oFrP823E7Nw2yzQAuinQmA6R2NRCRbyHR/RuRNPY+gIds425lgUkJBxi1/tWR67oObEIUbcXW01vnnPTqsNmhJuNBtgtJnRZ3KJtZ0HVfrrmLa958N/KAHzmqAc++4/s/MMPIL0Vryg90QW5qvkiBQsfE1rsWeV9jlRzunMOkBZpLqc9VIrxSmYArZ1yMYbnmK27STTyYULdBah5N7W2tQFZRLSXwluHw4Z38d5tybL9xO8QltrJbE59i2dhtCRXHY3CdOcZCJTGHjqsrQSzfrY5S/jaO/WBiH0QafX5u/WxrNUxsO1WrwL2dGVKhPkS4avrWaK1X2cG3xnPOoIX2ein4kFdO4pdetXcpgKufQiNIaPMljtPWabbsWhqYdaU4sU4hs/Fa/WjH2v1ncdWXXxOaGsBVZ99ptDqg7A3yLa2dQHX2NPVqW5oMhwm+tuoq98A7WHc1UvOfCCAvw57ddihvZGxcD5d2cG8xP2NIk9GBnI5hUWWO/cQV1fhlNOE4ZwTFML7LM+pOkLmkvCgrViJioWLU7fRBgugx5rGUCZU1JQO8wJbaNv9engXa67eJ+5I7d5bl9UE50ibuhKw5p5zURsQYzptJHN/k+7qn3B7K4N1fdLj4PpIDssPG4jsJzFuF2mu+pLOS1COHJYGXFkVqMuFU8H2CD4Vaqeqgqicb323rQxUdUWLnQKw09R6k2Y6cmM1BMw5LGksXUNDhiU33CXEODgV9Arc62AeulaMXaaasQ5SaqQORKwdwLpWZrUdkjXVVrYJa6xTHxh6uVD7n5nBb6Owzo+5H6NXucMPI7A4jgFudrsk64RP4lf7BPZlh9edZXrkryhYrjZhdnr01a4smFwkuY7eQs7zBqvB5qU2wa+7lg3vy0RCWq/cHoYcSRNxxxPjDhGcPnjyqAaLhh2WZWk/9gtdJYm3ubGHtkFjAA3nWW0YsUiVUM7R3GcL4JhLIUfQGdfKcT9O30RfnR3yMIw+bMnwdkrlcQhruSxV9SW7LiddFjlfIvPZpvAud2zRqtVOvQibZV+eK3norOa4XS6qr53RYu5OPQdg8V5mHU4LkUhIxLZ9URyNXiTaakxjuWefI3ymbmcuib6brN2+QQ+Zz+eZcvfVlVwHw9r/+hlx9Yrr8wG81fVRD4PoY1krPWxv35q8XtajLwluEzt2VK6Xfm95pxXxsti7KefOLriWS4MGVasnTxnRcErf6VRDq8l2ehuALR3mzmoRd2xtEO2pweHuxAm71piRpEKwVdiEreVQmHNKVjybbu/xXJsGGYN2ViZ2lm2HmG9SWv3zbX4zBXB50uMe+oc6Z8GhGr31JsSAy2o06CXuAiEn5Krj1Rxg6+gvqtF4prNOVl775BWJ552/b2dhWMuk80hXxd6srG1HN+Re2X1vnuxNWM5OWtLGqC1oiWaHdRXF8rbf9oGSsm/f2IGDQxP69oEBYl9ahb3PfVdvNwxw5oEyvJm/Tbv66R34OLw+irH63LX64J3XA2F1IgXgK9uslxBWiSdVgF5mXZHynRkEve0oaj4lrEZ0VBmLa+/xGY2VUMDYW0tqMrZ+X2Q4jVVY0sIVzNRjxhZw8VFyrbx20HXM3kJ3LuY2mBUrl5GrcOda8Qj0nixEyn3y8BlaCULrbYTVP2D2OL7qy0c+Dr1fha2ig8j1hnFVvWarXoBfSTnBL17euwR6p9zKF68RcZrVNjz3bTqhsm9LzdgAa9y54SxOzBbBO4s9iwSUrFlrKW0bEC4eh6yCqZ6kbWa3VmM2FWjkATZ0V7UU1MfCLcYWXzVt2GTQxN4rptF8k3vxP8D2ZrLq6qCHYfWRVBXRbXVgdqNkMcmnq0wsfIlMQIjjZJlV+XI/EJWuFgSvzVxKZ/Z2npfd2ugzOoMWohQFji0D2GkbbbhiTDaJHNImzSGD3FuRjDE8CA4FAoJrJpEFtb4WxqJS773vINgS62DK0laPTpMGrgXqO31bsymss5uWXn7Vfhoh/CbK6jNH3Q3Xz0YRP4y6Okqvbt3gCfIpLjavGb7ss51xQq3ytYkAX7oIXIpaTJtvK9fTtqvNPoY2UAQNwG1TkZ0arelsFdpCpe29wAXY2LhaM6HWbBsV4UEsUH2hz2pTtpNb247FiE2YAX30aI1orme7odV1TNiiWAs21DldT5Oz7hjAfgKwt9BWlwc9FKcPc9nGL1kD6NNVSNFLVrDwxPAVCS7jX57t2u4hBtJ9tAbnOwKjk/fOeyg6q0+eZsXmOTCcpGapTeLtrt24Oo5Z2/NqyZCBSod3X4B5dFzI20xTWkZkxzbZEloCStIuA7Z3HEGzOZr0Eq25RQz8LNt+/ZTqmG/9pm7rC8c9FKxfl8g6Q+xFqaovkl/lyXbrleRa406L4jWp7WyL0xtVbXGn6m4wDVuwtVk6pWzAc4SqShntoI49JW29DFqsrXNphHV4/aWcRtDMqDZdo3Vl9u2LFatj4dCtFFBsOSpHzcJZMKWVVVsd25uIrE9f7LeSA58/7bElwENJrYNpZtwusTy9IRWG4UwFoHJ5v0rceb8ajg7uFxnYYdNajAkzUxdXStLsO0VjUKp1KF0l2tfabu592GpNaga2XhjHFdcca4xtqlILbHaN0oErYq+rtL6ZNdxyApI06zuQc3MRnURhDRxv4gWOF+JjQfsgVuuL9+xjma2DjBAOUiy+lBG+ZPfVzM5Gr5cphnSZYnjtyNJ3QlycDri0V6POpsuLlqwV3WDZ4OdoI8UlNYojFXdya1irvd6islM26JfkgU8hHF37bsVYQGxBRowYw3YdMmTMVOnbAM4HGubcBIP0No0nN4lTIctrIfwweuuFxz4Wyl9HlKVfEmX5U+gbIjnlxLsYnS+3Cs3vpLlwJmnlaUPWA3zptDkX7DnARMkeSQsMm+iCPjoV09yJ16acvaeZ7kEWIk07ZmoXZN8Lg2k+Nn8wM2eNLRukfYCBP1Nky11MFk7ULugyFXYb97hy961U12cPeyhuH0l5GXx5Lwaf+EL5IodiV082tyiPXi7yy2TrPJED7t0wVLZ+VfAO69upeG3eLWPWFguKBo5YQ2UxFWAbxsFbCru9sMh21Jx5MU8+7sX0bYhRfa8t6nYYXFtHk7VXxbW1LUcUya5b+yozRGIJ6zTGVdlsvXEe9gii6zEU19cmt8iOTlguB3DiU16lcx12tOnkNpUz9gDZL+nYnSx8Z86R4abyL/Zh3JmheVrsIGJLhJGtsMmgJclO2ZuIrrYMVVzDlcdk23lI7Ri3wWBqZC3UpoSsYXNMDzadmFSxV254cVrnrmyjWObycI+hWyxzhk+5F59v0mQ9gNb6yoRWHlxbAfm2ZkV6wot3Pg5ql1+MCG5TYPAITcvLDQKLqw2CSyHB3lq1oadlK3iiVdb2H6pGuuq5AcqJwNUrXGWG1XKYNiv75L5cYrSOm1c9SF4KRuIeLWjuVC+EzssUCgfEyq3i9rXT4yCip1LqyinVYWm0+OW8N0xkH8VpPY7N+j14rEO+YcTNgMBdn/il/gFIZ2uvcKxHWeTS7pI973zeuxrb0NO11zW4I3NzTF4dUHegRWpKg9jR2OADfO3k+DUklzi3qW1hJsu0OBgI+CQsIYuFWxfg3joR6vYkRmxrw1xoT2WTYjgO6gWYNaDrvsL7y5OMP/Mwv1nm8igO63dgr0iO4wG91WRpwpNevPP2AvsAxjNxQD4brlyYYaddk1inKwKLdgyAnhahq/XdDG3dPsVogYv3Fr9ohLTtyoo9JRvDpljDqEd2G1hYwNTrsEi4stpy7qKr+hbWbu+Yjow5+iSOjE60j9spMOZtZIBOLZhz6Bz4Ro3rIwmsx1JXvxdphUAHNQvf5r7YdeP0kuVXVj1tnPSycUK8c62lW5u8ep77sxKzOKQ2wvSOc6Jxb7XQexiv5YTYTXVflbq2F8eMYIe1munRBBMRtng1XMzdsPNe3DGIve46fwlJZOnRKGvbuIbaINSVlSZdT4WEeDdmHyfIejhX9buyVMcceZAbz8FgeboyccUXRHTLmXZgG/xe4VeV7sQvu6DQeWNlfQIMM47q3sB2Qjf2vWrQY47Je1llzM1WBe+8t3DdntnrF63KsbEKnjikeO9hrSztOtKBZ7NmOZsuh+i5w7aoL5DJrUjJjYD3Z+Az/NK9+H2zIOtB/NTXZ6aOyYUAN4uDjvlkFwilY4g8n7hf6UmIPAtcF698b/G6nVNbO8849uiYs0Oz6BkcKGs12XlC1gduQ6CmsVXUtleqEULMqG3vgRULji1WWsimsLKZbKbLYMwOgCN2khyESHdeMvoQ3HItKmHa2Z4x9sasnJcF/9e//38=';

const FORBIDDEN_KEYS = new Set<string>(['__proto__', 'constructor', 'prototype']);

function assertSafeManifestTree(val: unknown): void {
  if (typeof val !== 'object' || val === null) return;
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) assertSafeManifestTree(val[i]);
    return;
  }
  const names = Object.getOwnPropertyNames(val);
  for (let i = 0; i < names.length; i++) {
    const k = names[i];
    if (FORBIDDEN_KEYS.has(k)) throw new RangeError(`Prototype pollution key forbidden in manifest: ${k}`);
    assertSafeManifestTree((val as Record<string, unknown>)[k]);
  }
}

/** Decode the raw-DEFLATE Base64 M64 manifest under a strict fail-closed byte cap. */
export function decodeM64ManifestPayload(
  payloadZ64: string,
  maxOutputBytes: number = M64_MANIFEST_MAX_INFLATED_BYTES,
): M64ShardManifest {
  if (!Number.isInteger(maxOutputBytes) || maxOutputBytes < 0 || maxOutputBytes > M64_MANIFEST_MAX_INFLATED_BYTES) {
    throw new RangeError(`Invalid M64 manifest maxOutputBytes ${String(maxOutputBytes)}`);
  }
  const parsed: unknown = JSON.parse(decodeUtf8Bytes(inflateRawBase64(payloadZ64, maxOutputBytes)));
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new RangeError('Invalid M64 manifest JSON payload');
  }
  assertSafeManifestTree(parsed);
  const obj = parsed as Record<string, unknown>;
  if (
    typeof obj.schemaVersion !== 'string' ||
    typeof obj.version !== 'string' ||
    obj.deliveryTier !== 'tier1b_pooled' ||
    !Array.isArray(obj.shards) ||
    typeof obj.trackA !== 'object' ||
    obj.trackA === null ||
    Array.isArray(obj.trackA) ||
    typeof obj.trackB !== 'object' ||
    obj.trackB === null ||
    Array.isArray(obj.trackB)
  ) {
    throw new RangeError('Malformed M64 manifest structure');
  }
  const frozenShards = Object.freeze(
    obj.shards.map((entry, idx) => {
      if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
        throw new RangeError(`Malformed M64 manifest shard entry at index ${idx}`);
      }
      const e = entry as Record<string, unknown>;
      if (typeof e.shardPath !== 'string' || e.shardPath.length === 0 || typeof e.sha256File !== 'string') {
        throw new RangeError(`Missing shardPath or sha256File at manifest index ${idx}`);
      }
      return Object.freeze({ ...(e as unknown as M64ShardManifestEntry) });
    }),
  );
  return Object.freeze({
    ...(obj as unknown as M64ShardManifest),
    trackA: Object.freeze({ ...(obj.trackA as M64TrackSummary) }),
    trackB: Object.freeze({ ...(obj.trackB as M64TrackSummary) }),
    shards: frozenShards,
  });
}

/** Lightweight Tier 1B pooled .ohge v1 manifest (zero coordinate vectors, strictly lazy). */
export const M64_SHARD_MANIFEST: M64ShardManifest = decodeM64ManifestPayload(M64_MANIFEST_Z64);

/** Null-prototype SHA-256 SRI lookup table keyed by relative .ohge shardPath. */
export const OHGE_SHARD_INTEGRITY_MANIFEST: Readonly<Record<string, OhgeShardIntegrityEntry>> = (() => {
  const rec = Object.create(null) as Record<string, OhgeShardIntegrityEntry>;
  for (let i = 0; i < M64_SHARD_MANIFEST.shards.length; i++) {
    const s = M64_SHARD_MANIFEST.shards[i];
    rec[s.shardPath] = Object.freeze({
      sha256File: s.sha256File,
      sha256Inflated: s.sha256Inflated,
      crc32Compressed: s.crc32Compressed,
      ohgeFileBytes: s.ohgeFileBytes,
      inflatedBytes: s.inflatedBytes,
      maxOutputLengthCap: s.maxOutputLengthCap,
    });
  }
  return Object.freeze(rec);
})();

/** Look up one M64 shard entry by (track, epoch, worldScope). */
export function getM64ShardEntry(
  track: 'track_a' | 'track_b',
  epoch: ExtendedMapEpoch,
  worldScope: RegionalWorldScopeId,
): M64ShardManifestEntry | undefined {
  for (let i = 0; i < M64_SHARD_MANIFEST.shards.length; i++) {
    const s = M64_SHARD_MANIFEST.shards[i];
    if (s.track === track && s.epoch === epoch && s.worldScope === worldScope) return s;
  }
  return undefined;
}

/** Filter M64 shard entries by optional track, epoch, and/or worldScope. */
export function listM64Shards(filter?: {
  readonly track?: 'track_a' | 'track_b';
  readonly epoch?: ExtendedMapEpoch;
  readonly worldScope?: RegionalWorldScopeId;
}): readonly M64ShardManifestEntry[] {
  if (!filter) return M64_SHARD_MANIFEST.shards;
  return M64_SHARD_MANIFEST.shards.filter(
    s =>
      (!filter.track || s.track === filter.track) &&
      (!filter.epoch || s.epoch === filter.epoch) &&
      (!filter.worldScope || s.worldScope === filter.worldScope),
  );
}
