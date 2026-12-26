class RepairsController < ApplicationController
  before_action :require_manager, only: %i[new create complete]
  before_action :set_repair, only: %i[show complete]

  def index
    @view = params[:view].to_s.presence_in(%w[open completed])
    @query = params[:q].to_s.strip

    repairs = Repair.joins(:tool).includes(:tool)
    repairs = repairs.where(completed_on: nil) if @view == "open"
    repairs = repairs.where.not(completed_on: nil) if @view == "completed"
    if @query.present?
      repairs = repairs.where(
        "tools.name LIKE :q ESCAPE '\\' OR tools.code LIKE :q ESCAPE '\\' OR repairs.issue LIKE :q ESCAPE '\\'",
        q: "%#{Repair.sanitize_sql_like(@query)}%"
      )
    end

    # Open repairs first, longest waiting at the top; then the latest completions.
    @repairs = repairs.order(Arel.sql(
      "repairs.completed_on IS NOT NULL, repairs.completed_on DESC, repairs.opened_on ASC, repairs.id ASC"
    ))
  end

  def show
  end

  def new
    @repair = Repair.new(tool_id: params[:tool_id])
    load_tools
    @unavailable_tool = Tool.find_by(id: @repair.tool_id) unless @tools.any? { |tool| tool.id == @repair.tool_id }
  end

  def create
    attributes = params.expect(repair: [ :tool_id, :issue ])
    @repair = Repair.new(
      tool_id: attributes[:tool_id],
      operator: current_operator,
      issue: attributes[:issue],
      opened_on: Date.current
    )

    if save_repair
      redirect_to repair_path(@repair), notice: "Repair opened.", status: :see_other
    else
      load_tools
      render :new, status: :unprocessable_content
    end
  end

  def complete
    @resolution = params.expect(repair: [ :resolution ])[:resolution].to_s

    if @repair.completed_on.present?
      redirect_to repair_path(@repair), alert: "This repair was already completed.", status: :see_other
    elsif @repair.complete(resolution: @resolution)
      redirect_to repair_path(@repair), notice: "Repair completed.", status: :see_other
    else
      @repair.restore_attributes([ :completed_on ])
      render :show, status: :unprocessable_content
    end
  end

  private

  def set_repair
    @repair = Repair.find(params[:id])
  end

  def load_tools
    @tools = Tool.available.order(:code).to_a
  end

  def save_repair
    @repair.save
  rescue ActiveRecord::RecordNotUnique
    @repair.errors.add(:tool, "already has an open repair")
    false
  end
end
