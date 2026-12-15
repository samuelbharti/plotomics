test_that("network() builds an htmlwidget with the expected payload", {
  nodes <- data.frame(
    id = c("a", "b", "c"),
    x = c(0, 1, 2),
    y = c(0, 1, 0),
    size = c(4, 8, 6),
    group = c("G1", "G1", "G2"),
    label = c("Alpha", "Beta", "Gamma"),
    stringsAsFactors = FALSE
  )
  edges <- data.frame(
    source = c("a", "b"),
    target = c("b", "c"),
    weight = c(1.5, 2),
    stringsAsFactors = FALSE
  )
  w <- network(nodes, edges,
    layout = "precomputed", iterations = 100, label_threshold = 5
  )

  expect_s3_class(w, "htmlwidget")
  expect_equal(w$x$data$columns$id, c("a", "b", "c"))
  expect_equal(w$x$data$columns$source, c("a", "b"))
  expect_equal(w$x$data$columns$target, c("b", "c"))
  expect_equal(w$x$data$columns$x, c(0, 1, 2))
  expect_equal(w$x$data$columns$size, c(4, 8, 6))
  expect_equal(w$x$data$columns$weight, c(1.5, 2))
  expect_equal(w$x$data$meta$nodeGroup, c("G1", "G1", "G2"))
  expect_equal(w$x$data$meta$nodeLabels, c("Alpha", "Beta", "Gamma"))
  expect_equal(w$x$options$layout, "precomputed")
  expect_equal(w$x$options$iterations, 100)
  expect_equal(w$x$options$labelThreshold, 5)
})

test_that("network() omits optional columns when absent", {
  nodes <- data.frame(id = c("a", "b"), stringsAsFactors = FALSE)
  edges <- data.frame(
    source = "a", target = "b", stringsAsFactors = FALSE
  )
  w <- network(nodes, edges)

  expect_null(w$x$data$columns$x)
  expect_null(w$x$data$columns$size)
  expect_null(w$x$data$columns$weight)
  expect_null(w$x$data$meta$nodeGroup)
  expect_null(w$x$data$meta$nodeLabels)
  expect_equal(w$x$options$layout, "forceatlas2")
})

test_that("network() forwards a palette override", {
  nodes <- data.frame(id = c("a", "b"), stringsAsFactors = FALSE)
  edges <- data.frame(source = "a", target = "b", stringsAsFactors = FALSE)
  w <- network(nodes, edges, palette = c("#111111", "#222222"))
  expect_equal(w$x$options$palette, c("#111111", "#222222"))
})

test_that("network() validates its input", {
  nodes <- data.frame(id = "a", stringsAsFactors = FALSE)
  edges <- data.frame(source = "a", target = "a", stringsAsFactors = FALSE)

  expect_error(network(list(id = "a"), edges), "has to be a data frame")
  expect_error(network(nodes, list(source = "a")), "has to be a data frame")
  expect_error(
    network(data.frame(foo = 1), edges), "has to have an `id` column"
  )
  expect_error(
    network(nodes, data.frame(a = 1, b = 2)), "has to have the columns `source` and `target`"
  )
})

test_that("network() rejects duplicate node ids", {
  nodes <- data.frame(id = c("a", "a"), stringsAsFactors = FALSE)
  edges <- data.frame(source = "a", target = "a", stringsAsFactors = FALSE)
  expect_error(network(nodes, edges), "`nodes` has duplicate ids: a.")
})

test_that("network() rejects an edge referencing a missing node", {
  nodes <- data.frame(id = c("a", "b"), stringsAsFactors = FALSE)
  edges <- data.frame(source = "a", target = "z", stringsAsFactors = FALSE)
  expect_error(
    network(nodes, edges),
    "Some edge endpoints are not found among node ids: z."
  )
})

test_that("network() requires x/y when layout is precomputed", {
  nodes <- data.frame(id = c("a", "b"), stringsAsFactors = FALSE)
  edges <- data.frame(source = "a", target = "b", stringsAsFactors = FALSE)
  expect_error(
    network(nodes, edges, layout = "precomputed"),
    "needs the columns `x` and `y`"
  )
})

test_that("network() rejects a factor coordinate column", {
  nodes <- data.frame(
    id = c("a", "b"), x = factor(c("0", "1")), y = c(0, 1),
    stringsAsFactors = FALSE
  )
  edges <- data.frame(source = "a", target = "b", stringsAsFactors = FALSE)
  expect_error(network(nodes, edges), "`x` has to be numeric")
})

test_that("network() rejects empty nodes", {
  nodes <- data.frame(id = character(0), stringsAsFactors = FALSE)
  edges <- data.frame(
    source = character(0), target = character(0), stringsAsFactors = FALSE
  )
  expect_error(network(nodes, edges), "`nodes` has to hold at least one row")
})

test_that("network() forwards a theme override", {
  nodes <- data.frame(id = c("a", "b"), stringsAsFactors = FALSE)
  edges <- data.frame(source = "a", target = "b", stringsAsFactors = FALSE)
  w <- network(nodes, edges, theme = list(background = "#333"))
  expect_equal(w$x$options$theme$background, "#333")
  expect_null(network(nodes, edges)$x$options$theme)
})

test_that("network() forwards the directed option (default FALSE)", {
  nodes <- data.frame(id = c("a", "b"), stringsAsFactors = FALSE)
  edges <- data.frame(source = "a", target = "b", stringsAsFactors = FALSE)
  expect_false(network(nodes, edges)$x$options$directed)
  expect_true(network(nodes, edges, directed = TRUE)$x$options$directed)
})

test_that("network() passes a per-edge color column when present", {
  nodes <- data.frame(id = c("a", "b", "c"), stringsAsFactors = FALSE)
  edges <- data.frame(
    source = c("a", "b"), target = c("b", "c"),
    color = c("#ff0000", "#00ff00"), stringsAsFactors = FALSE
  )
  w <- network(nodes, edges)
  expect_equal(w$x$data$columns$color, c("#ff0000", "#00ff00"))

  edges_plain <- data.frame(source = "a", target = "b", stringsAsFactors = FALSE)
  expect_null(network(nodes, edges_plain)$x$data$columns$color)
})

test_that("network() labels default-size nodes and draws a group legend", {
  nodes <- data.frame(id = c("a", "b"), group = c("G1", "G2"),
                      stringsAsFactors = FALSE)
  edges <- data.frame(source = "a", target = "b", stringsAsFactors = FALSE)
  w <- network(nodes, edges)
  # A node of the default size 4 reaches the label threshold.
  expect_equal(w$x$options$labelThreshold, 4)
  expect_equal(w$x$options$defaultNodeSize, 4)
  expect_true(w$x$options$showLegend)
  expect_false(network(nodes, edges, show_legend = FALSE)$x$options$showLegend)
})

test_that("network() sends the levels of a factor group, in order", {
  nodes <- data.frame(id = c("a", "b", "c"))
  nodes$group <- factor(c("Low", "High", "Low"),
    levels = c("High", "Mid", "Low")
  )
  edges <- data.frame(source = "a", target = "b")
  w <- network(nodes, edges)
  # The levels go with the text; from the text alone, the browser would
  # take the groups in the order the nodes have them and leave "Mid" out.
  expect_equal(w$x$data$meta$nodeGroup, c("Low", "High", "Low"))
  expect_equal(w$x$data$meta$nodeGroupLevels, c("High", "Mid", "Low"))
  # Text groups state no order.
  nodes$group <- as.character(nodes$group)
  expect_null(network(nodes, edges)$x$data$meta$nodeGroupLevels)
  # One level still goes as an array.
  nodes$group <- factor("Only", levels = "Only")[c(1, 1, 1)]
  json <- jsonlite::toJSON(
    network(nodes, edges)$preRenderHook(network(nodes, edges))$x,
    auto_unbox = TRUE
  )
  expect_match(json, '"nodeGroupLevels":["Only"]', fixed = TRUE)
})

test_that("network() leaves the edge colour to the theme by default", {
  nodes <- data.frame(id = c("a", "b"))
  edges <- data.frame(source = "a", target = "b")
  # No colour is sent, so the edges take theirs from the theme, and a dark
  # theme does not get light edges.
  expect_null(network(nodes, edges)$x$options$defaultEdgeColor)
  w <- network(nodes, edges, default_edge_color = "#d62728")
  expect_equal(w$x$options$defaultEdgeColor, "#d62728")
})

test_that("network() sends a missing edge colour as null", {
  nodes <- data.frame(id = c("a", "b", "c"))
  edges <- data.frame(
    source = c("a", "b"), target = c("b", "c"), color = c("#d62728", NA)
  )
  w <- network(nodes, edges)
  # null, not the text "NA", with the NA setting htmlwidgets writes it
  # with: the browser gives the edge the default colour.
  json <- jsonlite::toJSON(
    w$preRenderHook(w)$x,
    na = "null", auto_unbox = TRUE
  )
  expect_match(json, '"color":["#d62728",null]', fixed = TRUE)
})

test_that("network() sends an R colour name for the edges as hex", {
  nodes <- data.frame(id = c("a", "b"))
  edges <- data.frame(source = "a", target = "b")
  # The browser cannot read "grey85", so it goes as hex.
  w <- network(nodes, edges, default_edge_color = "grey85")
  expect_equal(w$x$options$defaultEdgeColor, "#D9D9D9")
  w <- network(nodes, edges, default_edge_color = "#d62728")
  expect_equal(w$x$options$defaultEdgeColor, "#d62728")
})

test_that("network() reads columns by their exact names", {
  nodes <- data.frame(id = c("a", "b"), x_pos = c(0, 1), y_pos = c(0, 1),
                      size_rank = c(1, 2), group_id = c("G1", "G2"),
                      label_text = c("A", "B"))
  edges <- data.frame(source = "a", target = "b", weight_raw = 2,
                      color_hint = "red")
  expect_no_warning(w <- network(nodes, edges))
  expect_false(any(c("x", "y", "size", "weight", "color") %in%
                     names(w$x$data$columns)))
  expect_false(any(c("nodeGroup", "nodeLabels") %in% names(w$x$data$meta)))
  expect_error(network(nodes, edges, layout = "precomputed"),
               "needs the columns `x` and `y` in `nodes`")
})

test_that("network() sends legend_position, and a bad one is an error", {
  nodes <- data.frame(id = c("a", "b"), group = c("G1", "G2"))
  edges <- data.frame(source = "a", target = "b")
  expect_equal(network(nodes, edges)$x$options$legendPosition, "right")
  for (p in c("top", "bottom", "none")) {
    expect_equal(
      network(nodes, edges, legend_position = p)$x$options$legendPosition, p
    )
  }
  for (bad in list("left", c("top", "right"), NA_character_, 1, NULL)) {
    expect_error(network(nodes, edges, legend_position = bad),
      '`legend_position` has to be one of "top", "bottom", "right" or "none".',
      fixed = TRUE
    )
  }
  # It comes after the arguments of earlier releases, before the titles.
  expect_equal(
    utils::tail(names(formals(network)), 4),
    c("legend_position", "title", "subtitle", "caption")
  )
})

test_that("network() warns on an infinite value only", {
  nodes <- data.frame(id = c("a", "b", "c"), value = c(Inf, NA, -Inf))
  edges <- data.frame(source = "a", target = "b")
  expect_warning(
    w <- network(nodes, edges),
    "^`value` has 2 infinite value\\(s\\); those nodes are drawn as missing\\.$"
  )
  expect_equal(w$x$data$columns$value, c(Inf, NA, -Inf))
})

test_that("network() sends a value and a colour per node", {
  nodes <- data.frame(
    id = c("a", "b", "c"),
    value = c(1.5, NA, -2),
    color = c("#ff0000", NA, "grey40"),
    stringsAsFactors = FALSE
  )
  edges <- data.frame(source = "a", target = "b", stringsAsFactors = FALSE)
  # A missing value is drawn grey with an NA entry, as documented, so it
  # gives no warning.
  expect_no_warning(
    w <- network(nodes, edges,
      colormap = "rdbu", vmax = 3, legend_title = "log2 fold change"
    )
  )
  expect_equal(w$x$data$columns$value, c(1.5, NA, -2))
  # An R colour name CSS lacks goes as hex; a missing colour stays NA.
  expect_equal(w$x$data$meta$nodeColor, c("#ff0000", NA, "#666666"))
  expect_equal(w$x$options$colormap, "rdbu")
  expect_equal(w$x$options$vmax, 3)
  expect_null(w$x$options$vmin)
  expect_equal(w$x$options$legendTitle, "log2 fold change")
})

test_that("network() checks its colour options", {
  nodes <- data.frame(id = c("a", "b"), stringsAsFactors = FALSE)
  edges <- data.frame(source = "a", target = "b", stringsAsFactors = FALSE)
  expect_error(network(nodes, edges, colormap = "magma"), "should be one of")
  expect_error(network(nodes, edges, vmin = NA), "single finite number")
  expect_error(
    network(nodes, edges, legend_title = 3), "`legend_title` has to be"
  )
  expect_error(
    network(transform(nodes, value = c("x", "y")), edges),
    "`value` has to be numeric"
  )
})

test_that("network() select_labels names node ids", {
  nodes <- data.frame(id = c("JUN", "FOS", "MYC"), stringsAsFactors = FALSE)
  edges <- data.frame(source = "JUN", target = "FOS", stringsAsFactors = FALSE)
  w <- network(nodes, edges, select_labels = c("JUN", "MYC", "JUN", NA))
  expect_equal(w$x$options$selectLabels, c("JUN", "MYC"))
  expect_warning(
    w <- network(nodes, edges, select_labels = c("JUN", "TP53")),
    "names 1 node\\(s\\) not in the `id` column: TP53"
  )
  expect_equal(w$x$options$selectLabels, "JUN")
  expect_error(
    network(nodes, edges, select_labels = 1:2), "character vector of node ids"
  )
  expect_null(network(nodes, edges)$x$options$selectLabels)
})

test_that("network() takes a link group and a link key", {
  nodes <- data.frame(
    id = c("n1", "n2"), gene = c("JUN", "FOS"), stringsAsFactors = FALSE
  )
  edges <- data.frame(source = "n1", target = "n2", stringsAsFactors = FALSE)
  w <- network(nodes, edges, link_group = "genes", link_key = "gene")
  expect_equal(w$x$options$linkGroup, "genes")
  expect_equal(w$x$options$linkKey, "key")
  expect_equal(w$x$data$columns$key, c("JUN", "FOS"))
  w <- network(nodes, edges)
  expect_null(w$x$options$linkGroup)
  expect_null(w$x$options$linkKey)
  expect_error(
    network(nodes, edges, link_key = "symbol"), "which `data` does not have"
  )
})

test_that("size_by sizes the nodes by area and sends a key of round values", {
  nodes <- data.frame(id = c("a", "b", "c", "d"), partners = c(1, 37, NA, 19))
  edges <- data.frame(source = "a", target = "b")
  w <- network(nodes, edges, size_by = "partners")
  size <- w$x$data$columns$size
  expect_equal(size[c(1, 2)], c(3, 12))
  expect_true(is.na(size[3]))
  # Half way in value is half way in area.
  expect_equal(size[4]^2, (9 + 144) / 2)
  key <- w$x$options$sizeKey
  expect_equal(key$title, "partners")
  expect_equal(unlist(key$values), c(10, 20, 30))
  expect_equal(unlist(key$radii), sqrt(9 + 135 * (c(10, 20, 30) - 1) / 36))
  # The key goes as arrays, one value too.
  json <- as.character(htmlwidgets:::toJSON(w$x$options))
  expect_match(json, '"values":\\[10,20,30\\]')
  one <- network(data.frame(id = c("a", "b"), k = c(4, 4)), edges,
    size_by = "k", size_range = c(2, 6), size_title = "links"
  )
  expect_equal(one$x$data$columns$size, rep(sqrt((4 + 36) / 2), 2))
  expect_match(as.character(htmlwidgets:::toJSON(one$x$options)),
    '"sizeKey":\\{"title":"links","values":\\[4\\],"radii":\\['
  )
  # Plain sizes in px send no key.
  plain <- network(data.frame(id = c("a", "b"), size = c(4, 8)), edges)
  expect_null(plain$x$options$sizeKey)
})

test_that("the round values of the size key match JavaScript's", {
  expect_equal(bv_size_breaks(1, 37), c(10, 20, 30))
  expect_equal(bv_size_breaks(0, 1), c(0, 0.2, 0.4, 0.6, 0.8, 1))
  expect_equal(bv_size_breaks(3, 1200), c(200, 400, 600, 800, 1000, 1200))
  expect_equal(bv_size_breaks(5, 5), 5)
})

test_that("size_by checks its column and the range", {
  nodes <- data.frame(id = c("a", "b"), k = c(1, Inf), size = c(3, 4))
  edges <- data.frame(source = "a", target = "b")
  expect_error(network(nodes, edges, size_by = "deg"),
    "`size_by` has to name a column of `nodes`"
  )
  expect_error(network(nodes, edges, size_by = "k"),
    "Give `size_by` or a `size` column of `nodes`, not both"
  )
  nodes$size <- NULL
  expect_error(network(nodes, edges, size_by = "k", size_range = c(0, 4)),
    "`size_range` has to be two numbers above 0"
  )
  expect_error(network(nodes, edges, size_by = "k", size_title = NA),
    "`size_title` has to be a single string"
  )
  expect_warning(
    w <- network(nodes, edges, size_by = "k"),
    "`k` has 1 infinite value\\(s\\); those nodes take `default_node_size`"
  )
  expect_true(is.na(w$x$data$columns$size[2]))
})
