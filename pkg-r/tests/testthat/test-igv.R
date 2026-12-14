# The options as the browser gets them, as JSON text.
igv_json <- function(w) {
  as.character(htmlwidgets:::toJSON(w$preRenderHook(w)$x$options))
}

test_that("igv() assembles a config from the convenience arguments", {
  w <- igv(
    genome = "hg38",
    locus = "chr8:127,736,588-127,739,371",
    tracks = list(list(name = "t", url = "t.bw", format = "bigWig"))
  )

  expect_s3_class(w, "igv")
  expect_s3_class(w, "htmlwidget")
  # Config-driven: no data columns.
  expect_equal(w$x$data$columns, list())
  expect_equal(w$x$options$genome, "hg38")
  expect_equal(w$x$options$locus, "chr8:127,736,588-127,739,371")
  expect_equal(w$x$options$tracks[[1]]$url, "t.bw")
  expect_null(w$x$options$config)
})

test_that("igv() passes a full config through and sends no other option", {
  cfg <- list(genome = "hg19", locus = "chr1:1-1000")
  w <- igv(genome = "hg38", locus = "chr2", config = cfg)

  expect_equal(w$x$options, list(config = cfg))
})

test_that("igv() defaults to hg38, 480 px high, with no tracks", {
  w <- igv()
  expect_equal(w$x$options, list(genome = "hg38"))
  expect_equal(w$sizingPolicy$defaultHeight, 480)
  expect_null(igv(tracks = list())$x$options$tracks)
})

test_that("igv(genome = NULL) sends a null genome", {
  # Leaving the key out would let the browser's "hg38" default take its
  # place, so NULL has to reach the browser as null.
  w <- igv(genome = NULL, locus = "chr1")
  expect_true("genome" %in% names(w$x$options))
  expect_null(w$x$options$genome)
  expect_identical(igv_json(w), '{"genome":null,"locus":"chr1"}')
})

test_that("igv() sends the options Python sends for the same arguments", {
  # tests/test_igv.py checks the same JSON for the same arguments.
  expect_identical(igv_json(igv()), '{"genome":"hg38"}')
  expect_identical(
    igv_json(igv(
      genome = "hg38",
      locus = "chr8:127,736,588-127,739,371",
      tracks = list(
        list(name = "CTCF", url = "t.bw", format = "bigWig", height = 80),
        list(name = "genes", url = "g.bed", format = "bed")
      )
    )),
    paste0(
      '{"genome":"hg38","locus":"chr8:127,736,588-127,739,371",',
      '"tracks":[{"name":"CTCF","url":"t.bw","format":"bigWig","height":80},',
      '{"name":"genes","url":"g.bed","format":"bed"}]}'
    )
  )
  expect_identical(
    igv_json(igv(config = list(
      genome = "hg19",
      locus = "chr1:1-1000",
      tracks = list(list(name = "t", url = "t.bw"))
    ))),
    paste0(
      '{"config":{"genome":"hg19","locus":"chr1:1-1000",',
      '"tracks":[{"name":"t","url":"t.bw"}]}}'
    )
  )
  # Tracks need a genome; with none, R and Python both stop.
  expect_identical(
    igv_json(igv(genome = NULL, locus = "chr1")),
    '{"genome":null,"locus":"chr1"}'
  )
})

test_that("igv() sends the R colours of a track as hex", {
  # The browser cannot read "grey20" or "steelblue4", and igv.js drew such
  # a track in its default colour.
  w <- igv(tracks = list(list(
    url = "t.bw", color = "grey20", altColor = "steelblue4",
    colorBy = "strand"
  )))
  track <- w$x$options$tracks[[1]]
  expect_identical(track$color, "#333333")
  expect_identical(track$altColor, "#36648B")
  expect_identical(track$colorBy, "strand")

  # A CSS colour, a hex value and rgb() stay as given.
  w <- igv(tracks = list(list(
    url = "t.bw", color = "green", altColor = "rgb(0,0,255)",
    coverageColor = "#123456"
  )))
  track <- w$x$options$tracks[[1]]
  expect_identical(track$color, "green")
  expect_identical(track$altColor, "rgb(0,0,255)")
  expect_identical(track$coverageColor, "#123456")

  # The tracks of a full config too.
  w <- igv(config = list(
    genome = "hg38",
    tracks = list(list(url = "t.bw", color = "firebrick3"))
  ))
  expect_identical(w$x$options$config$tracks[[1]]$color, "#CD2626")
  expect_identical(w$x$options$config$genome, "hg38")

  # An entry of config$tracks that is not a track leaves the others to
  # convert. Before, one such entry left every colour as given.
  w <- igv(config = list(
    genome = "hg38",
    tracks = list(list(url = "a.bw", color = "grey20"), list(), "b.bw")
  ))
  tracks <- w$x$options$config$tracks
  expect_identical(tracks[[1]]$color, "#333333")
  expect_identical(tracks[[2]], list())
  expect_identical(tracks[[3]], "b.bw")

  # Entries that end in Colors hold one colour per key.
  w <- igv(tracks = list(list(
    url = "a.bam",
    nucleotideColors = list(A = "grey20", C = "#0000FF")
  )))
  expect_identical(
    w$x$options$tracks[[1]]$nucleotideColors,
    list(A = "#333333", C = "#0000FF")
  )
})

test_that("igv() checks its arguments", {
  expect_error(igv(config = "hg19"), "`config` needs to be a named list")
  expect_error(igv(config = list("hg19")), "`config` needs to be a named list")
  expect_error(
    igv(config = data.frame(genome = "hg19")),
    "`config` needs to be a named list"
  )

  msg <- "`tracks` needs to be a list of igv.js track configurations."
  expect_error(igv(tracks = "t.bw"), msg, fixed = TRUE)
  # A single track has to be wrapped in list().
  expect_error(igv(tracks = list(url = "t.bw")), msg, fixed = TRUE)
  expect_error(igv(tracks = list("t.bw")), msg, fixed = TRUE)
  expect_error(igv(tracks = list(list())), msg, fixed = TRUE)
  expect_error(igv(tracks = data.frame(url = "t.bw")), msg, fixed = TRUE)

  msg <- "`genome` needs to be one string, or NULL for no genome."
  expect_error(igv(genome = 38), msg, fixed = TRUE)
  expect_error(igv(genome = c("hg38", "hg19")), msg, fixed = TRUE)
  expect_error(igv(genome = NA_character_), msg, fixed = TRUE)

  msg <- "`locus` needs to be one string."
  expect_error(igv(locus = 5), msg, fixed = TRUE)
  expect_error(igv(locus = c("chr1", "chr2")), msg, fixed = TRUE)
})

test_that("igvOutput() and renderIgv() make a Shiny igv output", {
  skip_if_not_installed("shiny")
  out <- as.character(igvOutput("genome"))
  expect_match(out, 'id="genome"', fixed = TRUE)
  expect_match(out, 'class="igv html-widget', fixed = TRUE)
  expect_match(out, "height:480px", fixed = TRUE)
  render <- renderIgv(igv(locus = "MYC"))
  expect_true(is.function(render))
})

test_that("igv() stops on tracks with no genome and no config", {
  track <- list(list(name = "t", url = "t.bw"))
  expect_error(
    igv(genome = NULL, tracks = track),
    paste0(
      "`genome` has to be given with `tracks`, such as \"hg38\". For an ",
      "assembly igv.js does not know, pass a `config` with a `reference`."
    ),
    fixed = TRUE
  )
  # No tracks, or a config, is fine without a genome.
  expect_silent(igv(genome = NULL))
  expect_silent(igv(genome = NULL, tracks = list()))
  expect_silent(igv(genome = NULL, tracks = track,
                    config = list(reference = list(fastaURL = "r.fa"))))
})
