# frozen_string_literal: true
module BauplanUI
  register :artwork, kind: :media, required: {src: :src, alt: :string},
    optional: BASE.merge(INTERACTION).merge(ratio: %w[wide square landscape], label: :text, icon: :icon) do |n|
    if BauplanUI.bound?(n) && n[:alt].strip.empty? && !n[:label]
      BauplanUI.fail_at("artwork.alt", "provide nonblank alt or label for interactive artwork")
    end
    body = proc do
      img(src: n[:src], alt: n[:alt])
      span { glyph(n[:icon]) if n[:icon]; plain n[:label] } if n[:label]
    end
    if BauplanUI.bound?(n)
      action_tag(n, **attrs(n), class: "bpu-art", data_ratio: n.fetch(:ratio, "wide"), &body)
    else
      div(**attrs(n.except(:disabled)), class: "bpu-art", data_ratio: n.fetch(:ratio, "wide"),
        data_state: n[:disabled] ? "disabled" : nil, aria_disabled: n[:disabled] ? "true" : nil, &body)
    end
  end

  register :media_row, kind: :action, required: {src: :src, label: :text},
    optional: BASE.merge(INTERACTION).merge(detail: :text, meta: :text) do |n|
    action_tag(n, **attrs(n), class: "bpu-media-row") do
      img(src: n[:src], alt: "")
      span { strong { plain n[:label] }; small { plain n[:detail] } if n[:detail] }
      span { plain n[:meta] } if n[:meta]
    end
  end
end
