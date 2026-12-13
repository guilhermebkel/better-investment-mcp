#!/bin/sh
# Why: a test holds this run until its gate file exists and counts the runs that start in its log; the bytes pass through unchanged, as in the fake OCR.
echo started >> "$FAKE_OCR_GATE_DIR/started"
while [ ! -f "$FAKE_OCR_GATE_DIR/gate" ]; do sleep 0.05; done
cat
