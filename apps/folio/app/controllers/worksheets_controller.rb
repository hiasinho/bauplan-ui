class WorksheetsController < ApplicationController
  before_action :find_worksheet, except: :create

  rescue_from(Worksheet::Closed) { closed }
  rescue_from(Worksheet::Moved) { show_latest }

  def create
    @estimate = Estimate.find(params[:estimate_id]) if params[:estimate_id]
    redirect_to edit_worksheet_path(Worksheet.start(current_user, @estimate)), status: :see_other
  rescue Estimate::Conflict
    @refused = "This estimate can no longer be edited"
    render "estimates/show", status: :conflict
  end

  # The review page.
  def show
    @preview = @worksheet.preview
    redirect_to edit_worksheet_path(@worksheet) unless @preview.valid?(:review)
  end

  def edit
    @preview = @worksheet.preview
  end

  def update
    return keep_typing if request.format.json?

    step = params[:step].to_s
    # "Replace it" on the conflict page names the exact version it replaces.
    edition = step[/\Areplace-(\d+)\z/, 1] || params[:edition]
    removed = step[/\Aremove-(\d+)\z/, 1]&.to_i
    @worksheet.keep!(typed, edition:) do |rows|
      next rows + [Worksheet::BLANK_LINE] if step == "add"

      removed ? rows.reject.with_index { |_, i| i == removed } : rows
    end

    case step
    when "review" then check(:review) { redirect_to worksheet_path(@worksheet), status: :see_other }
    when "save"   then file_as(send_it: false, edition: @worksheet.edition)
    else
      flash[:focus_line] = [removed || Float::INFINITY, @worksheet.rows.size - 1].min if removed || step == "add"
      redirect_to edit_worksheet_path(@worksheet), status: :see_other
    end
  rescue Worksheet::Moved, Worksheet::Closed
    refuse_typing
  end

  # From the review page: files the version that page showed, or nothing.
  def file
    @worksheet.expect!(params[:edition])
    file_as(send_it: params[:step] == "send", edition: params[:edition])
  end

  def destroy
    @worksheet.discard!(edition: params[:edition])
    redirect_to @worksheet.estimate || estimates_path, status: :see_other, notice: "Unsaved changes discarded"
  end

  private

  def find_worksheet
    raise Estimate::Forbidden unless current_user.clerk?

    @worksheet = current_user.worksheets.find(params.expect(:id))
    closed if @worksheet.closed_at && action_name != "update" # update still holds typed text
  end

  def closed
    redirect_to @worksheet.estimate || estimates_path, status: :see_other,
      notice: "That worksheet was already saved or discarded"
  end

  def typed
    params.require(:estimate).permit(*Worksheet::FIELDS, lines_attributes: Worksheet::LINE_FIELDS).to_h
  end

  # Background save while typing: keep the text, answer with server totals and
  # the version the next write has to name.
  def keep_typing
    @worksheet.keep!(typed, edition: params[:edition])
    render json: {edition: @worksheet.edition, texts: helpers.live_totals(@worksheet.preview)}
  rescue Worksheet::Moved then head :conflict
  rescue Worksheet::Closed then head :gone
  end

  # A button press from an editor that fell behind. Nothing is written; the typed
  # text comes back with an explicit choice.
  def refuse_typing
    @unsaved = @worksheet.closed_at ? :closed : :moved
    @preview = Worksheet.new(user: current_user, estimate: @worksheet.estimate, payload: @worksheet.payload.merge(Worksheet.clean(typed))).preview
    render :edit, status: @unsaved == :closed ? :gone : :conflict
  end

  # Send, save or discard pressed on a page showing an older version.
  def show_latest
    @worksheet.reload
    return closed if @worksheet.closed_at

    @moved = true
    @preview = @worksheet.preview
    render @preview.valid?(:review) && action_name == "file" ? :show : :edit, status: :conflict
  end

  def file_as(send_it:, edition:)
    check(send_it ? :review : :draft) do
      record = @worksheet.file!(send_it:, edition:)
      redirect_to record, status: :see_other,
        notice: send_it ? "#{record.reference} sent for approval" : "#{record.reference} saved as a draft"
    end
  rescue Estimate::Conflict
    @worksheet.reload
    @preview = @worksheet.preview
    @refused = true
    render :show, status: :conflict
  end

  def check(context)
    @preview = @worksheet.preview
    return yield if @preview.valid?(context)

    render :edit, status: :unprocessable_entity
  end
end
