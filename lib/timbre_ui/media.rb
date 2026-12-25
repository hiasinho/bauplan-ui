# frozen_string_literal: true
module Timbre
  register :artwork, kind: :media, required: {src: :src, alt: :string},
    optional: BASE.merge(ratio: %w[wide square landscape], label: :text, icon: :icon) do |n|
    div(**attrs(n), class: 'tmb-art', data_ratio: n.fetch(:ratio,'wide')) do
      img(src:n[:src], alt:n[:alt])
      span { glyph(n[:icon]) if n[:icon]; plain n[:label] } if n[:label]
    end
  end

  register :media_row, kind: :action, required: {src: :src, label: :text},
    optional: BASE.merge(detail: :text, meta: :text, disabled: :bool) do |n|
    button(**attrs(n), class:'tmb-media-row', type:'button') do
      img(src:n[:src],alt:'')
      span { strong { plain n[:label] }; small { plain n[:detail] } if n[:detail] }
      span { plain n[:meta] } if n[:meta]
    end
  end
end
