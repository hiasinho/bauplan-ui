# frozen_string_literal: true
module BauplanUI
  DISPLAY_BODY = {slot: %i[layout action control content group]}.freeze
  DISPLAY_INLINE = {slot: %i[content layout action control], min: 1}.freeze

  class View
    def display_tone_icon(tone)
      {
        "positive" => "circle-check",
        "warning" => "triangle-exclamation-point",
        "danger" => "circle-exclamation-point",
        "accent" => "sparkles"
      }.fetch(tone, "info")
    end

    def display_trace_icon(status)
      {
        "done" => ["circle-check", "positive"],
        "running" => ["loader-circle", "accent"],
        "warning" => ["triangle-exclamation-point", "warning"],
        "error" => ["circle-x", "danger"],
        "pending" => ["circle-dashed", "neutral"]
      }.fetch(status, ["circle-dashed", "neutral"])
    end

    def display_file_icon(file_type)
      {
        "audio" => "file-music",
        "image" => "image",
        "archive" => "file-archive",
        "code" => "file-braces",
        "document" => "file-text",
        "file" => "paperclip"
      }.fetch(file_type, "paperclip")
    end

    def display_code_icon(language)
      case language.to_s.downcase
      when "bash", "sh", "shell", "zsh", "console" then "terminal"
      when "json", "jsonc" then "braces"
      else "code-xml"
      end
    end
  end

  register :alert, kind: :content, required: {title: :text},
    optional: BASE.merge(description: :inline, tone: TONES, icon: :icon, actions: ACTIONS,
      dismissible: :bool, children: DISPLAY_BODY) do |n|
    tone = n.fetch(:tone, "neutral")
    role = %w[danger warning].include?(tone) ? "alert" : "status"
    div(**attrs(n), class: "bpu-alert", data_tone: tone, role: role) do
      span(class: "bpu-alert-icon") { glyph(n.fetch(:icon) { display_tone_icon(tone) }) }
      div(class: "bpu-alert-body") do
        strong(class: "bpu-alert-title") { plain n[:title] }
        p(class: "bpu-alert-desc") { inline_text(n[:description]) } if n[:description]
        div(class: "bpu-alert-extra") { nodes(n[:children]) } if n[:children]&.any?
        div(class: "bpu-cluster bpu-alert-actions", data_gap: "sm") { nodes(n[:actions]) } if n[:actions]&.any?
      end
      if n[:dismissible]
        button(type: "button", class: "bpu-btn bpu-alert-dismiss", data_variant: "ghost", data_size: "sm",
          data_square: true, data_bpu_dismiss: "alert",
          aria_label: ui_t("alert.dismiss_label", title: n[:title]), title: ui_t("alert.dismiss")) do
          span(class: "bpu-btn-body") { glyph("x") }
        end
      end
    end
  end

  register :empty, kind: :content, required: {title: :text},
    optional: BASE.merge(description: :inline, icon: :icon, tone: TONES, media: {node: [:media]},
      actions: ACTIONS, variant: %w[panel plain], size: %w[sm md], level: {integer: [2, 6]}) do |n|
    tone = n.fetch(:tone, "neutral")
    section(**attrs(n), class: "bpu-empty", data_tone: tone,
      data_variant: n.fetch(:variant, "panel"), data_size: n.fetch(:size, "md")) do
      if n[:media]
        div(class: "bpu-empty-media") { draw(n[:media]) }
      else
        div(class: "bpu-empty-icon") { glyph(n.fetch(:icon, "inbox")) }
      end
      tag(:"h#{n.fetch(:level, 3)}", class: "bpu-empty-title") { plain n[:title] }
      p(class: "bpu-empty-desc") { inline_text(n[:description]) } if n[:description]
      div(class: "bpu-cluster bpu-empty-actions", data_gap: "sm", data_justify: "center") { nodes(n[:actions]) } if n[:actions]&.any?
    end
  end

  def self.item_root_action?(n)
    # Slots may contain interactive extensions, even inside several layout layers.
    bound?(n) && !n[:disabled] &&
      !(n[:trailing]&.any? || n[:leading] || n[:badge] || inline_link?(n[:description]))
  end

  register :item, kind: :content, required: {title: :text},
    optional: BASE.merge(INTERACTION).merge(description: :inline, meta: :text, icon: :icon, src: :src,
      badge: {node: [:content]}, leading: {node: %i[content media]}, trailing: ACTIONS,
      tone: TONES, variant: %w[default outline subtle], size: %w[sm md],
      selected: :bool, primary_data: :attrs) do |n|
    tone = n.fetch(:tone, "neutral")
    bound = BauplanUI.bound?(n)
    disabled = !!n[:disabled]
    has_trailing = n[:trailing]&.any?
    root_action = BauplanUI.item_root_action?(n)
    surface = bound && !disabled && !root_action
    nav_href = n[:href] && !BauplanUI.mutation?(n)
    state = disabled ? "disabled" : (n[:selected] ? "selected" : nil)
    primary_attrs = attrs(data: n[:primary_data])
    root_attrs = attrs(n.except(:disabled)).merge(
      class: "bpu-item",
      data_tone: tone,
      data_variant: n.fetch(:variant, "default"),
      data_size: n.fetch(:size, "md"),
      data_state: state,
      # Disabled applies to the primary interaction, not independent slotted actions.
      aria_disabled: disabled && !has_trailing && !n[:leading] && !n[:badge] ? "true" : nil,
      aria_current: (root_action && n[:selected]) ? "true" : nil,
      data_bpu_surface: surface ? true : nil
    )

    body = proc do
      if n[:leading]
        div(class: "bpu-item-media") { draw(n[:leading]) }
      elsif n[:src]
        img(class: "bpu-item-thumb", src: n[:src], alt: "")
      elsif n[:icon]
        span(class: "bpu-item-icon") { glyph(n[:icon]) }
      end
      div(class: "bpu-item-body") do
        div(class: "bpu-item-head") do
          if bound && !root_action
            action_tag(n, **primary_attrs, class: "bpu-item-link",
              data_bpu_primary: surface ? true : nil,
              aria_current: (!disabled && n[:selected]) ? "true" : nil) { plain n[:title] }
          else
            strong(class: "bpu-item-title") { plain n[:title] }
          end
          draw(n[:badge]) if n[:badge]
        end
        p(class: "bpu-item-desc") { inline_text(n[:description], links: !disabled) } if n[:description]
      end
      span(class: "bpu-item-meta") { plain n[:meta] } if n[:meta]
      if has_trailing
        div(class: "bpu-cluster bpu-item-trailing", data_gap: "xs") { nodes(n[:trailing]) }
      elsif nav_href && !disabled
        span(class: "bpu-item-chevron") { glyph("chevron-right") }
      end
    end

    if root_action
      action_tag(n, **root_attrs, **primary_attrs, &body)
    else
      div(**root_attrs, &body)
    end
  end

  register :kbd, kind: :content, required: {keys: :labels},
    optional: BASE.merge(separator: :string, size: %w[sm md], label: :text) do |n|
    sep = n[:separator]
    span(**attrs(n), class: "bpu-kbd-group", data_size: n.fetch(:size, "md")) do
      span(class: "bpu-sr") { plain n[:label] } if n[:label]
      n[:keys].each_with_index do |key, idx|
        if idx > 0 && sep && !sep.empty?
          span(class: "bpu-kbd-sep", aria_hidden: "true") { plain sep }
        end
        kbd(class: "bpu-kbd", aria_hidden: n[:label] ? "true" : nil) { plain key }
      end
    end
  end

  register :progress, kind: :content, required: {label: :text},
    optional: BASE.merge(value: {number: [0, 1_000_000_000]}, max: {number: [0.001, 1_000_000_000]},
      tone: TONES, size: %w[sm md lg], show_value: :bool, value_text: :text, hint: :inline) do |n|
    key = n.fetch(:id) { next_id }
    max = n.fetch(:max, 100)
    indeterminate = !n.key?(:value)
    val = indeterminate ? nil : [[n[:value], 0].max, max].min
    pct = indeterminate ? nil : ((val.to_f / max) * 100).round
    value_text = n.fetch(:value_text) do
      indeterminate ? ui_t("progress.indeterminate") : ui_t("progress.percent", value: pct)
    end
    show_value = n[:value_text] || (n[:show_value] && !indeterminate)
    div(**attrs(n), class: "bpu-progress", data_tone: n.fetch(:tone, "accent"),
      data_size: n.fetch(:size, "md"), data_state: indeterminate ? "indeterminate" : "determinate") do
      div(class: "bpu-progress-head") do
        label(class: "bpu-progress-label", for: part_id(key, "bar")) { plain n[:label] }
        span(class: "bpu-progress-val") { plain value_text } if show_value
      end
      progress_attrs = {
        id: part_id(key, "bar"),
        class: "bpu-progress-bar",
        max: max,
        aria_valuetext: value_text,
        aria_describedby: n[:hint] && part_id(key, "hint")
      }
      progress_attrs[:value] = val unless indeterminate
      progress(**progress_attrs) { plain value_text }
      small(id: part_id(key, "hint"), class: "bpu-progress-hint") { inline_text(n[:hint]) } if n[:hint]
    end
  end

  register :spinner, kind: :content, required: {},
    optional: BASE.merge(label: :text, show_label: :bool, size: %w[sm md lg], tone: TONES) do |n|
    label_text = n.fetch(:label) { ui_t("spinner.loading") }
    span(**attrs(n), class: "bpu-loader", role: "status", aria_live: "polite",
      data_size: n.fetch(:size, "md"), data_tone: n.fetch(:tone, "accent")) do
      span(class: "bpu-loader-ring", aria_hidden: "true")
      span(class: n[:show_label] ? "bpu-loader-label" : "bpu-sr") { plain label_text }
    end
  end

  register :skeleton, kind: :content, required: {},
    optional: BASE.merge(variant: %w[text heading circle rect row card],
      lines: {integer: [1, 8]}, width: %w[full lg md sm], height: %w[sm md lg], label: :text) do |n|
    variant = n.fetch(:variant, "text")
    width = n.fetch(:width, "full")
    height = n.fetch(:height, "md")
    div(**attrs(n), class: "bpu-skeleton-wrap", role: "status", aria_busy: "true",
      aria_label: n.fetch(:label) { ui_t("skeleton.loading") }, data_variant: variant, data_size: height) do
      case variant
      when "text"
        count = n.fetch(:lines, 3)
        count.times do |i|
          line_w = (count > 1 && i == count - 1) ? "md" : width
          span(class: "bpu-skeleton-bar", data_variant: "text", data_bpu_width: line_w, aria_hidden: "true")
        end
      when "heading"
        span(class: "bpu-skeleton-bar", data_variant: "heading", data_bpu_width: width, aria_hidden: "true")
      when "circle"
        span(class: "bpu-skeleton-bar", data_variant: "circle", data_size: height, aria_hidden: "true")
      when "rect"
        span(class: "bpu-skeleton-bar", data_variant: "rect", data_bpu_width: width, data_size: height, aria_hidden: "true")
      when "row"
        div(class: "bpu-skeleton-row", aria_hidden: "true") do
          span(class: "bpu-skeleton-bar", data_variant: "circle", data_size: "md")
          div(class: "bpu-skeleton-col") do
            span(class: "bpu-skeleton-bar", data_variant: "text", data_bpu_width: "md")
            span(class: "bpu-skeleton-bar", data_variant: "text", data_bpu_width: "lg")
          end
          span(class: "bpu-skeleton-bar", data_variant: "pill")
        end
      when "card"
        div(class: "bpu-skeleton-card", aria_hidden: "true") do
          span(class: "bpu-skeleton-bar", data_variant: "heading", data_bpu_width: "md")
          span(class: "bpu-skeleton-bar", data_variant: "rect", data_size: height)
          span(class: "bpu-skeleton-bar", data_variant: "text", data_bpu_width: "full")
          span(class: "bpu-skeleton-bar", data_variant: "text", data_bpu_width: "lg")
        end
      end
    end
  end

  register :separator, kind: :content, required: {},
    optional: BASE.merge(orientation: %w[horizontal vertical], label: :text, decorative: :bool),
    rules: [{when: {orientation: "vertical"}, exclude: :label}] do |n|
    orientation = n.fetch(:orientation, "horizontal")
    decorative = !!n[:decorative]
    if orientation == "vertical"
      div(**attrs(n), class: "bpu-separator", data_bpu_orientation: "vertical",
        role: decorative ? nil : "separator",
        aria_orientation: decorative ? nil : "vertical",
        aria_hidden: decorative ? "true" : nil)
    elsif n[:label]
      div(**attrs(n), class: "bpu-separator bpu-separator-labeled",
        role: decorative ? nil : "separator",
        aria_hidden: decorative ? "true" : nil) do
        span(class: "bpu-separator-label") { plain n[:label] }
      end
    else
      hr(**attrs(n), class: "bpu-separator", aria_hidden: decorative ? "true" : nil)
    end
  end

  register :typography, kind: :content,
    required: {variant: %w[h1 h2 h3 h4 lead body muted small blockquote code ul ol]},
    optional: BASE.merge(text: :text, cite: :text, items: :labels, tone: TONES),
    rules: [
      {when: {variant: "h1"}, require: :text, exclude: %i[items cite]},
      {when: {variant: "h2"}, require: :text, exclude: %i[items cite]},
      {when: {variant: "h3"}, require: :text, exclude: %i[items cite]},
      {when: {variant: "h4"}, require: :text, exclude: %i[items cite]},
      {when: {variant: "lead"}, require: :text, exclude: %i[items cite]},
      {when: {variant: "body"}, require: :text, exclude: %i[items cite]},
      {when: {variant: "muted"}, require: :text, exclude: %i[items cite]},
      {when: {variant: "small"}, require: :text, exclude: %i[items cite]},
      {when: {variant: "code"}, require: :text, exclude: %i[items cite]},
      {when: {variant: "blockquote"}, require: :text, exclude: :items},
      {when: {variant: "ul"}, require: :items, exclude: %i[text cite]},
      {when: {variant: "ol"}, require: :items, exclude: %i[text cite]}
    ] do |n|
    variant = n[:variant]
    common = attrs(n).merge(class: "bpu-typo", data_variant: variant, data_tone: n[:tone])
    case variant
    when "h1", "h2", "h3", "h4"
      tag(variant.to_sym, **common) { plain n[:text] }
    when "lead", "body", "muted", "small"
      p(**common) { plain n[:text] }
    when "code"
      code(**common) { plain n[:text] }
    when "blockquote"
      figure(**attrs(n), class: "bpu-typo-quote", data_tone: n[:tone]) do
        blockquote(class: "bpu-typo", data_variant: "blockquote") do
          p { plain n[:text] }
        end
        figcaption(class: "bpu-typo-cite") { plain ui_t("typography.citation", cite: n[:cite]) } if n[:cite]
      end
    when "ul", "ol"
      tag(variant.to_sym, **common) do
        n[:items].each { |entry| li { plain entry } }
      end
    end
  end

  CODE_COPY_MESSAGES = ENGLISH.fetch(:code_block).slice(*%i[copy copied copied_live]).freeze

  register :code_block, kind: :content, required: {code: :text},
    optional: BASE.merge(language: :text, filename: :text, copyable: :bool,
      line_numbers: :bool, highlight_lines: {list: {integer: [1, 10_000]}}, caption: :text) do |n|
    copyable = n.fetch(:copyable, true)
    show_head = n[:filename] || n[:language] || copyable
    lines = n[:code].split("\n", -1)
    highlighted = Array(n[:highlight_lines])
    use_lines = n[:line_numbers] || highlighted.any?
    region_label = n.fetch(:filename) do
      if n[:language]
        ui_t("code_block.language", language: n[:language])
      else
        ui_t("code_block.snippet")
      end
    end

    figure(**attrs(n), class: "bpu-code-block") do
      if show_head
        div(class: "bpu-code-head") do
          div(class: "bpu-code-meta") do
            glyph(display_code_icon(n[:language]))
            span(class: "bpu-code-filename") { plain n[:filename] } if n[:filename]
            span(class: "bpu-code-lang") { plain n[:language] } if n[:language]
          end
          if copyable
            div(class: "bpu-code-tools", data_bpu_i18n: ui_messages("code_block", **CODE_COPY_MESSAGES)) do
              button(type: "button", class: "bpu-btn bpu-code-copy", data_variant: "ghost", data_size: "sm",
                data_bpu_copy: "code", aria_label: ui_t("code_block.copy_label", label: region_label)) do
                span(class: "bpu-btn-body") do
                  glyph("copy")
                  span(class: "bpu-code-copy-label", data_bpu_copy_label: "true") do
                    plain ui_t("code_block.copy")
                  end
                end
              end
              span(class: "bpu-sr", role: "status", aria_live: "polite", data_bpu_copy_live: "true")
            end
          end
        end
      end
      div(class: "bpu-code-body", role: "region", tabindex: 0, aria_label: region_label) do
        pre(class: "bpu-code-pre", data_bpu_code_source: "true", data_bpu_numbered: use_lines ? "true" : nil) do
          code(class: "bpu-code-code", data_bpu_lang: n[:language]) do
            if use_lines
              lines.each_with_index do |line, idx|
                ln = idx + 1
                span(class: "bpu-code-line", data_state: highlighted.include?(ln) ? "highlighted" : nil) do
                  span(class: "bpu-code-ln", aria_hidden: "true") { plain ln.to_s } if n[:line_numbers]
                  span(class: "bpu-code-txt", data_bpu_code_line: "true") { plain(line.empty? ? " " : line) }
                end
              end
            else
              plain n[:code]
            end
          end
        end
      end
      figcaption(class: "bpu-code-caption") { plain n[:caption] } if n[:caption]
    end
  end

  register :attachment, kind: :content, required: {name: :text},
    optional: BASE.merge(INTERACTION).merge(meta: :text, file_type: %w[file audio image archive code document],
      src: :src, download: :bool, status: %w[ready uploading error],
      progress: {number: [0, 100]}, error: :text, actions: ACTIONS),
    rules: [{when: {status: "error"}, require: :error}] do |n|
    if n[:download]
      BauplanUI.fail_at("attachment.download", "requires href") unless n[:href]
      BauplanUI.fail_at("attachment.download", "only applies to GET navigation") if BauplanUI.mutation?(n)
      BauplanUI.fail_at("attachment.download", "cannot be combined with frame") if n[:frame]
    end
    status = n.fetch(:status, "ready")
    file_type = n.fetch(:file_type, n[:src] ? "image" : "file")
    bound = BauplanUI.bound?(n)
    disabled = !!n[:disabled]
    nav_href = n[:href] && !BauplanUI.mutation?(n)
    surface = bound && !disabled && status != "error"
    div(**attrs(n.except(:disabled)), class: "bpu-attachment", data_state: status,
      aria_disabled: disabled ? "true" : nil, data_bpu_surface: surface ? true : nil) do
      if n[:src]
        img(class: "bpu-attachment-thumb", src: n[:src], alt: "")
      else
        span(class: "bpu-attachment-icon") { glyph(display_file_icon(file_type)) }
      end
      div(class: "bpu-attachment-info") do
        if bound && status != "error"
          action_tag(n, class: "bpu-attachment-name",
            data_bpu_primary: surface ? true : nil,
            download: (nav_href && n[:download] && !disabled) ? true : nil) { plain n[:name] }
        else
          span(class: "bpu-attachment-name") { plain n[:name] }
        end
        if status == "error"
          small(class: "bpu-attachment-error", role: "alert") { plain n[:error] }
        elsif n[:meta]
          small(class: "bpu-attachment-meta") { plain n[:meta] }
        end
        if status == "uploading"
          bar_attrs = {class: "bpu-progress-bar bpu-attachment-progress", max: 100,
            aria_label: ui_t("attachment.uploading", name: n[:name])}
          bar_attrs[:value] = n[:progress] if n.key?(:progress)
          progress(**bar_attrs)
        end
      end
      if n[:actions]&.any?
        div(class: "bpu-cluster bpu-attachment-actions", data_gap: "xs") { nodes(n[:actions]) }
      elsif nav_href && n[:download] && status == "ready" && !disabled
        action_tag(n, class: "bpu-btn", data_variant: "ghost", data_size: "sm", data_square: true,
          download: true, aria_label: ui_t("attachment.download_label", name: n[:name]),
          title: ui_t("attachment.download")) do
          span(class: "bpu-btn-body") { glyph("download") }
        end
      end
    end
  end

  register :marker, kind: :content, required: {label: :text},
    optional: BASE.merge(detail: :text, icon: :icon, tone: TONES, variant: %w[pill line]) do |n|
    tone = n.fetch(:tone, "neutral")
    aria = if n[:detail]
      ui_t("marker.label_detail", label: n[:label], detail: n[:detail])
    else
      n[:label]
    end
    div(**attrs(n), class: "bpu-marker", role: "separator", aria_label: aria,
      data_tone: tone, data_variant: n.fetch(:variant, "pill")) do
      span(class: "bpu-marker-chip") do
        glyph(n[:icon]) if n[:icon]
        span(class: "bpu-marker-label") { plain n[:label] }
        span(class: "bpu-marker-detail") { plain n[:detail] } if n[:detail]
      end
    end
  end

  register :bubble, kind: :content, required: {},
    optional: BASE.merge(text: :inline, children: DISPLAY_INLINE, align: %w[start end center],
      tone: TONES, variant: %w[subtle solid outline], status: %w[sent pending streaming error],
      timestamp: :text, meta: :text) do |n|
    align = n.fetch(:align, "start")
    variant = n.fetch(:variant, align == "end" ? "solid" : "subtle")
    tone = n.fetch(:tone, align == "end" ? "accent" : "neutral")
    status = n.fetch(:status, "sent")
    div(**attrs(n), class: "bpu-bubble", data_align: align, data_variant: variant,
      data_tone: tone, data_state: status) do
      p(class: "bpu-bubble-text") { inline_text(n[:text]) } if n[:text]
      div(class: "bpu-bubble-body") { nodes(n[:children]) } if n[:children]&.any?
      if status == "streaming" && !n[:text] && !n[:children]&.any?
        span(class: "bpu-typing", role: "status", aria_label: ui_t("bubble.composing")) do
          3.times { span(class: "bpu-typing-dot", aria_hidden: "true") }
        end
      end
      if n[:timestamp] || n[:meta] || status != "sent"
        div(class: "bpu-bubble-foot") do
          span(class: "bpu-bubble-meta") { plain n[:meta] } if n[:meta]
          time(class: "bpu-bubble-time") { plain n[:timestamp] } if n[:timestamp]
          case status
          when "pending"
            span(class: "bpu-bubble-status") { glyph("clock"); span(class: "bpu-sr") { plain ui_t("bubble.sending") } }
          when "error"
            span(class: "bpu-bubble-status", role: "alert") { glyph("circle-exclamation-point"); plain ui_t("bubble.failed") }
          when "streaming"
            if n[:text] || n[:children]&.any?
              span(class: "bpu-bubble-status") { glyph("sparkles"); span(class: "bpu-sr") { plain ui_t("bubble.streaming") } }
            end
          end
        end
      end
    end
  end

  register :message, kind: :content, required: {author: :text},
    optional: BASE.merge(role: %w[user assistant system], avatar_src: :src, avatar_tone: TONES,
      badge: :text, timestamp: :text, text: :inline, children: {slot: %i[content layout action control group], min: 1},
      attachments: {slot: [:content], min: 1}, actions: ACTIONS,
      status: %w[sent pending streaming error], grouped: :bool) do |n|
    msg_role = n.fetch(:role, "assistant")
    align = {"user" => "end", "system" => "center"}.fetch(msg_role, "start")
    variant = {"user" => "solid", "system" => "outline"}.fetch(msg_role, "subtle")
    tone = {"user" => "accent", "system" => "neutral"}.fetch(msg_role, "neutral")
    grouped = !!n[:grouped]
    article(**attrs(n), class: "bpu-message", data_role: msg_role, data_align: align,
      data_state: n.fetch(:status, "sent"), data_bpu_grouped: grouped ? "true" : nil,
      aria_label: ui_t("message.from", author: n[:author])) do
      if msg_role != "system"
        div(class: "bpu-message-rail") do
          unless grouped
            draw_avatar(label: n[:author], src: n[:avatar_src], size: "sm",
              tone: n.fetch(:avatar_tone, msg_role == "user" ? "accent" : "neutral"))
          end
        end
      end
      div(class: "bpu-message-main") do
        unless grouped
          header(class: "bpu-message-head") do
            strong(class: "bpu-message-author") { plain n[:author] }
            draw_badge(label: n[:badge], tone: msg_role == "user" ? "accent" : "neutral") if n[:badge]
            time(class: "bpu-message-time") { plain n[:timestamp] } if n[:timestamp]
          end
        end
        if n[:text] || n[:children]&.any? || n[:status] == "streaming"
          bubble_props = {align: align, variant: variant, tone: tone, status: n.fetch(:status, "sent")}
          bubble_props[:text] = n[:text] if n[:text]
          bubble_props[:children] = n[:children] if n[:children]&.any?
          draw_bubble(bubble_props)
        end
        if n[:attachments]&.any?
          div(class: "bpu-message-attachments") { nodes(n[:attachments]) }
        end
        if n[:actions]&.any?
          div(class: "bpu-cluster bpu-message-actions", data_gap: "xs") { nodes(n[:actions]) }
        end
      end
    end
  end

  SCROLLER_MESSAGES = ENGLISH.fetch(:message_scroller).slice(*%i[latest jump_latest]).freeze

  register :message_scroller, kind: :group,
    required: {label: :text, children: {slot: %i[content group layout], min: 1}},
    optional: BASE.merge(height: %w[sm md lg], stick_to_bottom: :bool,
      unread_count: {integer: [0, 999]}, footer: {slot: %i[action control layout group content], min: 1}) do |n|
    unread = n.fetch(:unread_count, 0)
    stick = n.fetch(:stick_to_bottom, true)
    section(**attrs(n), class: "bpu-panel bpu-scroller", data_size: n.fetch(:height, "md"),
      data_bpu_scroller: "true", data_bpu_stick: stick ? "true" : "false",
      data_bpu_unread: unread.to_s, data_bpu_i18n: ui_messages("message_scroller", **SCROLLER_MESSAGES)) do
      div(class: "bpu-scroller-stage") do
        div(class: "bpu-scroller-viewport", role: "log", aria_label: n[:label], aria_live: "polite",
          aria_relevant: "additions", tabindex: 0, data_bpu_scroller_viewport: "true") do
          div(class: "bpu-scroller-list") { nodes(n[:children]) }
        end
        if unread > 0
          jump_label = ui_t("message_scroller.jump_unread", count: unread)
          label = ui_t("message_scroller.unread", count: unread)
        else
          jump_label = ui_t("message_scroller.jump_latest")
          label = ui_t("message_scroller.latest")
        end
        button(type: "button", class: "bpu-btn bpu-scroller-jump", data_variant: "solid", data_size: "sm",
          data_bpu_scroller_jump: "true", hidden: unread > 0 ? nil : true, aria_label: jump_label) do
          span(class: "bpu-btn-body") do
            glyph("arrow-down")
            span(data_bpu_scroller_label: "true") { plain label }
          end
        end
      end
      if n[:footer]&.any?
        footer(class: "bpu-panel-foot bpu-scroller-foot", data_justify: "between") { nodes(n[:footer]) }
      end
    end
  end

  QUESTION_RECORD = {
    record: {id: :id, prompt: :text, options: :choices},
    optional: {description: :text, multiple: :bool, required: :bool, selected: :labels,
      value: :text, allow_other: :bool, other_placeholder: :string}
  }.freeze

  QUESTIONNAIRE_MESSAGES = ENGLISH.fetch(:questionnaire).slice(*%i[step answered]).freeze

  register :questionnaire, kind: :group,
    required: {title: :text, questions: {list: QUESTION_RECORD}},
    optional: BASE.merge(description: :text, name: :text, mode: %w[list stepped],
      submit_label: :text, submit_type: %w[submit button], disabled: :bool,
      error: :text, status: %w[open submitted]) do |n|
    mode = n.fetch(:mode, "list")
    status = n.fetch(:status, "open")
    disabled = !!n[:disabled] || status == "submitted"
    prefix = n.fetch(:name, "questionnaire")
    questions = n[:questions]
    total = questions.length
    answered = questions.count { |q| q[:value] || q[:selected]&.any? }

    question_ids = {}
    questions.each_with_index do |q, i|
      if question_ids.key?(q[:id])
        BauplanUI.fail_at("questionnaire.questions[#{i}].id", "must be unique; already used by question #{question_ids[q[:id]] + 1}")
      end
      question_ids[q[:id]] = i
      if q[:value] && !q[:options].key?(q[:value])
        BauplanUI.unknown("questionnaire.questions[#{i}].value", q[:value], q[:options].keys)
      end
      Array(q[:selected]).each_with_index do |sel, j|
        unless q[:options].key?(sel)
          BauplanUI.unknown("questionnaire.questions[#{i}].selected[#{j}]", sel, q[:options].keys)
        end
      end
    end

    section(**attrs(n), class: "bpu-panel bpu-questionnaire", data_variant: mode,
      data_state: status, data_bpu_questionnaire: "true", data_bpu_mode: mode,
      data_bpu_total: total.to_s, data_bpu_step: "0",
      data_bpu_i18n: status == "submitted" ? nil : ui_messages("questionnaire", **QUESTIONNAIRE_MESSAGES)) do
      div(class: "bpu-panel-head") do
        div do
          h2 { plain n[:title] }
          p { plain n[:description] } if n[:description]
        end
        span(class: "bpu-badge", data_tone: status == "submitted" ? "positive" : "neutral",
          data_bpu_q_status: "true") do
          if status == "submitted"
            glyph("circle-check")
            plain ui_t("questionnaire.submitted")
          elsif mode == "stepped"
            plain ui_t("questionnaire.step", step: 1, total: total)
          else
            plain ui_t("questionnaire.answered", count: answered, total: total)
          end
        end
      end
      if n[:error]
        div(class: "bpu-alert", data_tone: "danger", role: "alert") do
          span(class: "bpu-alert-icon") { glyph("circle-exclamation-point") }
          div(class: "bpu-alert-body") { strong(class: "bpu-alert-title") { plain n[:error] } }
        end
      end
      div(class: "bpu-q-body") do
        questions.each_with_index do |q, idx|
          multiple = !!q[:multiple]
          chosen = multiple ? Array(q[:selected]) : [q[:value]].compact
          input_name = multiple ? "#{prefix}[#{q[:id]}][]" : "#{prefix}[#{q[:id]}]"
          fieldset(class: "bpu-q-step", data_bpu_q_step: idx.to_s,
            hidden: (mode == "stepped" && idx > 0) ? true : nil, disabled: disabled) do
            legend(class: "bpu-q-prompt") do
              span(class: "bpu-q-num", aria_hidden: "true") { plain (idx + 1).to_s }
              span { plain q[:prompt] }
              if q[:required]
                span(class: "bpu-q-req", aria_hidden: "true") { plain "*" }
                span(class: "bpu-sr") { plain ui_t("questionnaire.required") }
              end
            end
            p(class: "bpu-q-desc") { plain q[:description] } if q[:description]
            div(class: "bpu-q-options") do
              q[:options].each do |opt_val, opt_label|
                checked = chosen.include?(opt_val)
                label(class: "bpu-q-option") do
                  input(type: multiple ? "checkbox" : "radio", name: input_name, value: opt_val,
                    checked: checked, required: (!multiple && q[:required]) ? true : nil)
                  span(class: "bpu-q-mark", data_kind: multiple ? "checkbox" : "radio", aria_hidden: "true") do
                    glyph("check") if multiple
                  end
                  span(class: "bpu-q-label") { plain opt_label }
                end
              end
            end
            if q[:allow_other]
              other_id = next_id
              div(class: "bpu-field bpu-q-other") do
                label(for: other_id) { plain ui_t("questionnaire.other_note") }
                div(class: "bpu-input") do
                  input(id: other_id, type: "text", name: "#{prefix}[#{q[:id]}_other]",
                    placeholder: q.fetch(:other_placeholder) { ui_t("questionnaire.other_placeholder") }, disabled: disabled)
                end
              end
            end
          end
        end
      end
      if status != "submitted"
        footer(class: "bpu-panel-foot bpu-q-foot", data_justify: mode == "stepped" ? "between" : "end") do
          if mode == "stepped"
            div(class: "bpu-cluster", data_gap: "sm") do
              button(type: "button", class: "bpu-btn", data_variant: "outline", data_size: "sm",
                data_bpu_q_prev: "true", disabled: true) do
                span(class: "bpu-btn-body") { glyph("chevron-left"); plain ui_t("questionnaire.back") }
              end
              if total > 1
                button(type: "button", class: "bpu-btn", data_variant: "solid", data_size: "sm",
                  data_bpu_q_next: "true", disabled: disabled) do
                  span(class: "bpu-btn-body") { plain ui_t("questionnaire.next"); glyph("chevron-right") }
                end
              end
            end
          end
          button(type: n.fetch(:submit_type, "submit"), class: "bpu-btn", data_variant: "primary",
            data_bpu_q_submit: "true", hidden: (mode == "stepped" && total > 1) ? true : nil,
            disabled: disabled) do
            span(class: "bpu-btn-body") do
              glyph("check")
              plain n.fetch(:submit_label) { ui_t("questionnaire.submit") }
            end
          end
        end
      end
    end
  end

  TRACE_STEP_RECORD = {
    record: {label: :text, status: %w[pending running done warning error]},
    optional: {detail: :text, duration: :text, meta: :text, code: :text, open: :bool}
  }.freeze

  register :trace, kind: :group, required: {steps: {list: TRACE_STEP_RECORD}},
    optional: BASE.merge(title: :text, summary: :text, status: %w[running done warning error],
      duration: :text, collapsible: :bool, open: :bool) do |n|
    steps = n[:steps]
    overall = n.fetch(:status) do
      if steps.any? { |s| s[:status] == "error" } then "error"
      elsif steps.any? { |s| s[:status] == "running" } then "running"
      elsif steps.any? { |s| s[:status] == "warning" } then "warning"
      else "done"
      end
    end
    head_icon, head_tone = display_trace_icon(overall)

    render_list = proc do
      ol(class: "bpu-trace-list") do
        steps.each do |step|
          icon_name, step_tone = display_trace_icon(step[:status])
          expandable = step[:detail] || step[:code]
          li(class: "bpu-trace-item", data_state: step[:status], data_tone: step_tone) do
            if expandable
              details(class: "bpu-trace-step", open: step[:open] ? true : nil) do
                summary(class: "bpu-trace-row") do
                  span(class: "bpu-trace-dot") { glyph(icon_name) }
                  span(class: "bpu-trace-label") { plain step[:label] }
                  span(class: "bpu-trace-meta") { plain step[:meta] } if step[:meta]
                  span(class: "bpu-trace-dur") { plain step[:duration] } if step[:duration]
                  span(class: "bpu-trace-caret", aria_hidden: "true") { glyph("chevron-down") }
                end
                div(class: "bpu-trace-body") do
                  p(class: "bpu-trace-detail") { plain step[:detail] } if step[:detail]
                  if step[:code]
                    pre(class: "bpu-trace-code") { code { plain step[:code] } }
                  end
                end
              end
            else
              div(class: "bpu-trace-row") do
                span(class: "bpu-trace-dot") { glyph(icon_name) }
                span(class: "bpu-trace-label") { plain step[:label] }
                span(class: "bpu-trace-meta") { plain step[:meta] } if step[:meta]
                span(class: "bpu-trace-dur") { plain step[:duration] } if step[:duration]
              end
            end
          end
        end
      end
    end

    if n[:collapsible] && n[:title]
      details(**attrs(n), class: "bpu-panel bpu-trace", data_state: overall,
        data_tone: head_tone, open: n.fetch(:open, true) ? true : nil) do
        summary(class: "bpu-trace-head") do
          span(class: "bpu-trace-dot") { glyph(head_icon) }
          div(class: "bpu-trace-title-wrap") do
            strong(class: "bpu-trace-title") { plain n[:title] }
            small(class: "bpu-trace-summary") { plain n[:summary] } if n[:summary]
          end
          span(class: "bpu-trace-dur") { plain n[:duration] } if n[:duration]
          span(class: "bpu-trace-caret", aria_hidden: "true") { glyph("chevron-down") }
        end
        render_list.call
      end
    else
      section(**attrs(n), class: "bpu-panel bpu-trace", data_state: overall, data_tone: head_tone) do
        if n[:title] || n[:summary] || n[:duration]
          header(class: "bpu-trace-head") do
            span(class: "bpu-trace-dot") { glyph(head_icon) }
            div(class: "bpu-trace-title-wrap") do
              strong(class: "bpu-trace-title") { plain n[:title] } if n[:title]
              small(class: "bpu-trace-summary") { plain n[:summary] } if n[:summary]
            end
            span(class: "bpu-trace-dur") { plain n[:duration] } if n[:duration]
          end
        end
        render_list.call
      end
    end
  end

  DESCRIPTION_ITEM_RECORD = {
    record: {term: :text},
    optional: {
      value: :inline,
      detail: :inline,
      content: {node: %i[content action control layout]},
      actions: ACTIONS,
      icon: :icon,
      span: %w[default full]
    }
  }.freeze

  register :description_list, kind: :group,
    required: {items: {list: DESCRIPTION_ITEM_RECORD}},
    optional: BASE.merge(title: :text, description: :text, actions: ACTIONS,
      layout: %w[rows grid], columns: %w[2 3], variant: %w[plain panel], dividers: :bool) do |n|
    layout = n.fetch(:layout, "rows")
    BauplanUI.fail_at("description_list.columns", "requires layout grid") if n[:columns] && layout != "grid"
    n[:items].each_with_index do |item, i|
      unless item[:value] || item[:content]
        BauplanUI.fail_at("description_list.items[#{i}]", "provide value or content")
      end
    end
    variant = n.fetch(:variant, "plain")
    dividers = n.fetch(:dividers, layout == "rows")
    wrapped = variant == "panel" || n[:title] || n[:description] || n[:actions]&.any?

    render_dl = proc do |root_opts = {}|
      dl(**root_opts, class: "bpu-dl", data_bpu_layout: layout,
        data_columns: layout == "grid" ? n.fetch(:columns, "2") : nil,
        data_bpu_dividers: dividers ? "true" : "false") do
        n[:items].each do |item|
          div(class: "bpu-dl-item", data_bpu_span: item[:span] == "full" ? "full" : nil) do
            dt(class: "bpu-dl-term") do
              glyph(item[:icon]) if item[:icon]
              span { plain item[:term] }
            end
            dd(class: "bpu-dl-def") do
              div(class: "bpu-dl-main") do
                span(class: "bpu-dl-value") { inline_text(item[:value]) } if item[:value]
                div(class: "bpu-dl-slot") { draw(item[:content]) } if item[:content]
                small(class: "bpu-dl-detail") { inline_text(item[:detail]) } if item[:detail]
              end
              if item[:actions]&.any?
                div(class: "bpu-cluster bpu-dl-actions", data_gap: "xs") { nodes(item[:actions]) }
              end
            end
          end
        end
      end
    end

    if wrapped
      section(**attrs(n), class: variant == "panel" ? "bpu-panel bpu-dl-section" : "bpu-dl-section",
        data_variant: variant) do
        panel_head(n)
        render_dl.call
      end
    else
      render_dl.call(attrs(n))
    end
  end

  TIMELINE_ITEM_RECORD = {
    record: {title: :text},
    optional: {
      description: :text,
      timestamp: :text,
      meta: :text,
      icon: :icon,
      tone: TONES,
      badge: {node: [:content]},
      content: DISPLAY_BODY,
      actions: ACTIONS
    }
  }.freeze

  register :timeline, kind: :group,
    required: {items: {list: TIMELINE_ITEM_RECORD}},
    optional: BASE.merge(title: :text, description: :text, actions: ACTIONS,
      variant: %w[plain panel], size: %w[sm md]) do |n|
    variant = n.fetch(:variant, "plain")
    size = n.fetch(:size, "md")
    wrapped = variant == "panel" || n[:title] || n[:description] || n[:actions]&.any?

    render_ol = proc do |root_opts = {}|
      ol(**root_opts, class: "bpu-timeline", data_size: size) do
        n[:items].each do |item|
          tone = item.fetch(:tone, "neutral")
          li(class: "bpu-timeline-item", data_tone: tone) do
            div(class: "bpu-timeline-rail", aria_hidden: "true") do
              span(class: "bpu-timeline-marker") do
                if item[:icon]
                  glyph(item[:icon])
                else
                  span(class: "bpu-timeline-dot")
                end
              end
            end
            div(class: "bpu-timeline-body") do
              div(class: "bpu-timeline-head") do
                div(class: "bpu-timeline-title-row") do
                  strong(class: "bpu-timeline-title") { plain item[:title] }
                  draw(item[:badge]) if item[:badge]
                end
                time(class: "bpu-timeline-time") { plain item[:timestamp] } if item[:timestamp]
              end
              div(class: "bpu-timeline-meta") { plain item[:meta] } if item[:meta]
              p(class: "bpu-timeline-desc") { plain item[:description] } if item[:description]
              if item[:content]&.any?
                div(class: "bpu-timeline-content") { nodes(item[:content]) }
              end
              if item[:actions]&.any?
                div(class: "bpu-cluster bpu-timeline-actions", data_gap: "sm") { nodes(item[:actions]) }
              end
            end
          end
        end
      end
    end

    if wrapped
      section(**attrs(n), class: variant == "panel" ? "bpu-panel bpu-timeline-section" : "bpu-timeline-section",
        data_variant: variant) do
        panel_head(n)
        render_ol.call
      end
    else
      render_ol.call(attrs(n))
    end
  end
end
