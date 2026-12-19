# MD Reader Pro — Sample File

![Relative local image test](./sample-assets/banner.svg)

## LaTeX Math

Inline: $E = mc^2$ and \(\sum_{i=1}^{n} i = \frac{n(n+1)}{2}\).

Display:

$$
\int_0^\infty x^{s-1} e^{-x}\,dx = \Gamma(s)
$$

## Table with Instant Chart

Click **Chart** above this table to visualize the numbers, or click any column header to sort!

| Month | Sales ($) | Costs ($) | Margin (%) |
| :--- | ---: | ---: | ---: |
| Jan | 12,400 | 7,100 | 42.7% |
| Feb | 15,800 | 8,400 | 46.8% |
| Mar | 19,200 | 9,900 | 48.4% |
| Apr | 22,600 | 10,800 | 52.2% |

## Chart.js Block

```chart
{
  "type": "line",
  "data": {
    "labels": ["Jan", "Feb", "Mar", "Apr"],
    "datasets": [
      { "label": "Sales ($)", "data": [12400, 15800, 19200, 22600] },
      { "label": "Costs ($)", "data": [7100, 8400, 9900, 10800] }
    ]
  }
}
```

## Mermaid Diagram

```mermaid
flowchart LR
    File[sample.md] --> MD[Markdown]
    MD --> Math[KaTeX]
    MD --> Img[Local Images]
    MD --> Tbl[Sortable Table + Chart]
    MD --> Mer[Mermaid SVG]
```
