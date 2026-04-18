library(shiny)

ui <- fluidPage(
  titlePanel("Vehicle Dashboard"),
  sidebarLayout(
    sidebarPanel(
      selectInput(
        "xvar",
        "Choose field:",
        choices = names(mtcars),
        selected = "mpg"
      ),
      sliderInput("bins", "Histogram bins:", min = 5, max = 30, value = 12),
      checkboxInput("show_density", "Show density curve", value = TRUE)
    ),
    mainPanel(
      fluidRow(
        column(6, h4("Histogram"), plotOutput("hist_plot")),
        column(6, h4("Boxplot"), plotOutput("box_plot"))
      ),
      hr(),
      h4("Summary Stats"),
      tableOutput("summary_table")
    )
  )
)

server <- function(input, output) {
  selected_data <- reactive({
    mtcars[[input$xvar]]
  })

  output$hist_plot <- renderPlot({
    x <- selected_data()
    hist(
      x,
      breaks = input$bins,
      col = "#2E86DE",
      border = "white",
      main = paste("Distribution of", input$xvar),
      xlab = input$xvar
    )

    if (input$show_density) {
      lines(
        density(x),
        lwd = 2,
        col = "#E74C3C"
      )
    }
  })

  output$box_plot <- renderPlot({
    boxplot(
      selected_data(),
      col = "#58D68D",
      main = paste("Boxplot of", input$xvar),
      ylab = input$xvar
    )
  })

  output$summary_table <- renderTable({
    x <- selected_data()
    data.frame(
      Metric = c("Min", "Q1", "Median", "Mean", "Q3", "Max", "SD"),
      Value = c(
        min(x),
        quantile(x, 0.25),
        median(x),
        mean(x),
        quantile(x, 0.75),
        max(x),
        sd(x)
      )
    )
  }, digits = 2)
}

shinyApp(ui = ui, server = server)
