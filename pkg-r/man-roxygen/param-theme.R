#' @param theme Optional named list of theme overrides, such as colours and
#'   fonts, merged over the defaults of the plot in the browser. `NULL` uses the
#'   default theme. Its `padding` entry is the space in px between the edge of
#'   the widget and the plot: one number for every side, or numbers named
#'   `top`, `right`, `bottom` and `left` in a list or vector. A side left out
#'   keeps the default of 10.
<% if (exists("theme_palette", inherits = FALSE)) { -%>
#'   <%= gsub("\n\\s*", "\n#'   ", theme_palette) %>
<% } -%>
#'   A colour given as a CSS custom property, such as
#'   `background = "var(--bg)"`, takes the value the page gives it when the plot
#'   draws. When the page later changes the property, the parts drawn on a
#'   canvas keep the old colour until the plot draws again. To update them,
#'   resize the widget or render it again.
