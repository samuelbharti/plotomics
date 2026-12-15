import json
from collections import deque
from types import MappingProxyType

import pytest

from plotomics import IGV


def options_json(w):
    """The options as the browser gets them, as compact JSON text."""
    return json.dumps(w.options, separators=(",", ":"))


def test_igv_assembles_config_from_convenience_args():
    w = IGV(
        genome="hg38",
        locus="chr8:127,736,588-127,739,371",
        tracks=[{"name": "t", "url": "t.bw", "format": "bigWig"}],
    )
    assert w.options["genome"] == "hg38"
    assert w.options["locus"] == "chr8:127,736,588-127,739,371"
    assert w.options["tracks"][0]["url"] == "t.bw"
    assert "config" not in w.options
    # Config-driven: no data columns.
    assert w.data["columns"] == {}


def test_igv_passes_full_config_through():
    cfg = {"genome": "hg19", "locus": "chr1:1-1000"}
    w = IGV(genome="hg38", locus="chr2", config=cfg)
    assert w.options["config"] == cfg
    assert "genome" not in w.options
    assert "locus" not in w.options


def test_igv_omits_tracks_when_none():
    w = IGV(genome="hg38")
    assert w.options["genome"] == "hg38"
    assert "tracks" not in w.options


def test_igv_defaults_to_hg38():
    w = IGV()
    assert w.options["genome"] == "hg38"
    assert w._height == 480


def test_igv_sends_genome_none_as_null():
    # None is no genome, as genome: null in JavaScript; leaving the key out
    # would let the browser's "hg38" default take its place.
    w = IGV(genome=None, locus="chr1")
    assert "genome" in w.options
    assert w.options["genome"] is None


def test_igv_sends_the_options_r_sends_for_the_same_arguments():
    # pkg-r/tests/testthat/test-igv.R checks the same JSON for the same
    # arguments.
    assert options_json(IGV()) == '{"genome":"hg38"}'
    assert options_json(
        IGV(
            genome="hg38",
            locus="chr8:127,736,588-127,739,371",
            tracks=[
                {"name": "CTCF", "url": "t.bw", "format": "bigWig", "height": 80},
                {"name": "genes", "url": "g.bed", "format": "bed"},
            ],
        )
    ) == (
        '{"genome":"hg38","locus":"chr8:127,736,588-127,739,371",'
        '"tracks":[{"name":"CTCF","url":"t.bw","format":"bigWig","height":80},'
        '{"name":"genes","url":"g.bed","format":"bed"}]}'
    )
    assert options_json(
        IGV(
            config={
                "genome": "hg19",
                "locus": "chr1:1-1000",
                "tracks": [{"name": "t", "url": "t.bw"}],
            }
        )
    ) == (
        '{"config":{"genome":"hg19","locus":"chr1:1-1000",'
        '"tracks":[{"name":"t","url":"t.bw"}]}}'
    )
    # Tracks need a genome; with none, R and Python both stop.
    assert (
        options_json(IGV(genome=None, locus="chr1"))
        == '{"genome":null,"locus":"chr1"}'
    )


def test_igv_checks_its_arguments_as_r_does():
    # A config or a track that is not a dict stops here, not inside dict()
    # with a message about a "dictionary update sequence", and a genome or
    # a locus that is not a string does not go to the browser.
    with pytest.raises(ValueError, match="`config` needs to be a dict"):
        IGV(config="hg19")
    with pytest.raises(ValueError, match="`config` needs to be a dict"):
        IGV(config=[("genome", "hg19")])

    msg = "`tracks` needs to be a list of igv.js track configurations."
    for tracks in ("t.bw", {"url": "t.bw"}, ["t.bw"], [{}]):
        with pytest.raises(ValueError, match=msg):
            IGV(tracks=tracks)

    # Any sequence of mappings is a list of tracks.
    track = {"url": "t.bw"}
    for tracks in ((track,), deque([track]), [MappingProxyType(track)]):
        assert IGV(tracks=tracks).options["tracks"] == [track]

    msg = "`genome` needs to be one string, or None for no genome."
    for genome in (38, ["hg38", "hg19"]):
        with pytest.raises(ValueError, match=msg):
            IGV(genome=genome)

    with pytest.raises(ValueError, match="`locus` needs to be one string."):
        IGV(locus=5)
    with pytest.raises(ValueError, match="`locus` needs to be one string."):
        IGV(locus=["chr1", "chr2"])


def test_igv_stops_on_tracks_with_no_genome_and_no_config():
    track = [{"name": "t", "url": "t.bw"}]
    msg = (
        '`genome` has to be given with `tracks`, such as "hg38". For an '
        "assembly igv.js does not know, pass a `config` with a `reference`."
    )
    with pytest.raises(ValueError) as err:
        IGV(genome=None, tracks=track)
    assert str(err.value) == msg
    # No tracks, or a config, is fine without a genome.
    IGV(genome=None)
    IGV(genome=None, tracks=[])
    IGV(genome=None, tracks=track, config={"reference": {"fastaURL": "r.fa"}})
