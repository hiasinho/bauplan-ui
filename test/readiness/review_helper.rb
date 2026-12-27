# frozen_string_literal: true

module ReviewHelper
  def review_workspace
    settings = action_name.in?(%w[settings update_studio update_reviewer])
    {ui: :app_shell, mode: :page, width: action_name == "index" ? :wide : :form, label: "Workshop navigation",
     brand: {title: "Drawing desk", icon: "layers"},
     groups: [{links: [
       {label: "Review queue", icon: "list-checks", href: root_path(@context), current: !settings},
       {label: "Settings", icon: "settings-2", href: settings_path(@context), current: settings}
     ]}]}
  end

  def review_filters
    statuses = {"all" => "All"}.merge(Review::STATUSES)
    links = statuses.map do |status, label|
      selected = @review&.id if status == "all" || @review&.status == status
      {ui: :button, label:, variant: @status == status ? :solid : :ghost,
       aria: {current: (@status == status).to_s}, href: root_path(status:, selected:)}
    end
    {ui: :cluster, label: "Filter by status", gap: :xs, children: links}
  end

  def review_results
    unless @review
      return {ui: :empty, title: "No drawings in the queue"} if @status == "all"

      return {ui: :empty, title: "No drawings with this status",
              actions: [{ui: :button, label: "Show all drawings", href: root_path}]}
    end

    drawings = @reviews.map do |drawing|
      {ui: :item, title: "#{drawing.number} · #{drawing.title}", selected: drawing == @review,
       description: "#{drawing.project} · #{Review::STATUSES.fetch(drawing.status)}",
       href: root_path(status: @status, selected: drawing.id, anchor: "drawing")}
    end
    {ui: :columns, ratio: "1:1", gap: :lg,
     first: [{ui: :stack, label: "Drawings", gap: :xs, children: drawings}],
     second: [drawing_detail]}
  end

  def drawing_detail
    tone = {"pending" => :accent, "changes" => :warning, "approved" => :positive}.fetch(@review.status)
    updates = @reviewer.email_updates? ? Reviewer::FREQUENCIES.fetch(@reviewer.frequency) : "Email updates off"
    {ui: :card, id: "drawing", title: @review.title, description: @review.project,
     children: [
       (save_notice if notice == "Reviewer saved"),
       {ui: :description_list, layout: :grid, columns: "2", items: [
         {term: "Drawing", value: "#{@review.number} · Rev #{@review.revision}"},
         {term: "Status", content: {ui: :badge, tone:, dot: true, label: Review::STATUSES.fetch(@review.status)}},
         {term: "Review note", span: :full, value: @review.note},
         {term: "Reviewer", span: :full, value: @reviewer.name, detail: updates,
          actions: [{ui: :button, label: "Edit reviewer", id: "edit-reviewer", icon: "pencil",
                     href: reviewer_sheet_path(@review, @context), frame: "reviewer_editor"}]}
       ]}
     ].compact,
     footer_align: :between, footer: [
       {ui: :button, label: "Back to drawings", variant: :ghost, icon: "arrow-up", href: "#drawings"},
       {ui: :button, id: "archive-drawing", label: "Archive drawing", accessible_label: "Archive drawing #{@review.number}",
        variant: :danger, href: archive_review_path(@review, @context), frame: "archive_editor"}
     ]}
  end

  def archive_feedback
    if notice&.start_with?("Archived ")
      save_notice.merge(id: "archive-feedback")
    elsif params[:selected].present? && params[:selected] != @review&.to_param
      {ui: :alert, id: "archive-feedback", tone: :warning, title: "That drawing is no longer in this queue."}
    end
  end

  def archive_confirmation_title = "Archive drawing #{@target.number}?"

  def archive_confirmation_content(in_dialog:)
    cancel = if in_dialog
      {ui: :button, label: "Cancel", close: true}
    else
      {ui: :button, label: "Cancel", href: root_path(@context.merge(anchor: (@review ? "archive-drawing" : "drawings")))}
    end
    [
      {ui: :text, text: [{strong: @target.title}, " · #{@target.project}"]},
      {ui: :text, id: "archive-consequence", text: "This removes the drawing from the review queue. It does not delete the drawing."},
      {ui: :form, id: "archive-drawing-form", url: archive_review_path(@target, @context), method: :post,
       data: {"turbo-frame" => "_top", "archive-queue" => root_path(@context)}, children: [
         {ui: :cluster, gap: :sm, children: [
           cancel,
           {ui: :button, label: "Archive drawing", accessible_label: "Archive drawing #{@target.number}",
            described_by: "archive-consequence", type: :submit, variant: :danger}
         ]}
       ]}
    ]
  end

  def save_notice
    {ui: :alert, tone: :positive, title: notice, dismissible: true}
  end

  def studio_settings
    {ui: :card, title: "Studio",
     children: [
       (save_notice if notice == "Studio saved"),
       {ui: :error_summary, focus: true},
       {ui: :input, attribute: :name, label: "Studio name"},
       {ui: :input, attribute: :email, type: :email, required: true, label: "Studio email"}
     ].compact,
     footer: [{ui: :button, type: :submit, variant: :primary, label: "Save studio"}]}
  end

  def reviewer_fields
    [
      {ui: :error_summary, focus: true},
      {ui: :input, attribute: :name, label: "Reviewer name"},
      {ui: :switch, attribute: :email_updates, label: "Email updates"},
      {ui: :conditional, source: "reviewer_email_updates", checked: true, children: [
        {ui: :radio_group, attribute: :frequency, label: "Frequency",
         options: Reviewer::FREQUENCIES.map { |value, label| {value:, label:} }}
      ]}
    ]
  end

  def reviewer_editor(location)
    editor = {ui: location == :sheet ? :sheet : :card, title: location == :settings ? "Reviewer" : "Edit reviewer",
              description: "Changes apply to all drawings assigned to this reviewer.",
              children: reviewer_fields,
              footer: [{ui: :button, type: :submit, variant: :primary, label: "Save reviewer"}]}
    case location
    when :sheet
      editor[:open] = true
      editor[:footer].unshift(ui: :button, label: "Cancel", close: true)
    when :settings
      editor[:children].unshift(save_notice) if notice == "Reviewer saved"
    when :page
      editor[:footer].unshift(ui: :link, label: "Cancel", href: root_path(@context.merge(anchor: "drawing")))
    end
    editor
  end
end
