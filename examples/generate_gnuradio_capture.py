"""Generate a synthetic CF32 GNU Radio export; no audio device or SDR needed."""
import argparse
from pathlib import Path
from gnuradio import analog, blocks, gr

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("file", type=Path)
output = parser.parse_args().file
fs, count = 48000, 8192
graph = gr.top_block("CF32 deterministic two-tone")
positive = analog.sig_source_c(fs, analog.GR_COS_WAVE, 6000, .68, .18 - .09j)
negative = analog.sig_source_c(fs, analog.GR_COS_WAVE, -9000, .24, 0)
adder = blocks.add_vcc(1)
limit = blocks.head(gr.sizeof_gr_complex, count)
sink = blocks.file_sink(gr.sizeof_gr_complex, str(output), False)
graph.connect(positive, (adder, 0))
graph.connect(negative, (adder, 1))
graph.connect(adder, limit, sink)
graph.run()
sink.close()
assert output.stat().st_size == 8 * count
print(gr.version(), output, count, "complex samples at", fs, "Hz")
