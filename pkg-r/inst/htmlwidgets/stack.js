// htmlwidgets binding for stack_plots(). The bundled JS dependency (loaded
// first, see stack.yaml) registers the "stack" factory, which draws each plot
// of the stack through the binding of its own component; stack_plots() adds
// the script of each component to the page.
HTMLWidgets.widget(window.plotomics.htmlwidget("stack"));
