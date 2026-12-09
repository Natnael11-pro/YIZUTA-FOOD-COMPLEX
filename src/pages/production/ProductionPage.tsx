/* eslint-disable react-hooks/set-state-in-effect */
import { useState, useEffect, useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '../../config/supabase'
import { useAuth } from '../../context/AuthContext'
import { 
  Activity, CheckCircle, TrendingUp, Zap, Package, Plus, Send, 
  RefreshCw, Trash2, AlertTriangle, Factory, BarChart3, PieChart,
  Target, Award, Clock
} from 'lucide-react'
import AddBatchModal from '../../components/AddBatchModal'
import AddProductionLineModal from '../../components/AddProductionLineModal'
import RequestMaterialModal from '../../components/RequestMaterialModal'
import RequestApprovalModal from '../../components/RequestApprovalModal'

interface ProductionLine {
  id: string
  name: string
  product_type: string
  status: 'running' | 'maintenance' | 'stopped'
  efficiency: number
  target_output: number
  current_output: number
  created_at: string
}

interface Batch {
  id: string
  batch_id: string
  product: string
  line_id: string | null
  quantity: number
  status: 'in_progress' | 'quality_check' | 'completed'
  quality_status: 'pass' | 'fail' | 'pending'
  disposition?: 'rework' | 'scrap' | 'downgrade' | null
  created_at: string
}

interface MaterialRequest {
  id: string
  requested_by_name: string
  material_name: string
  quantity: number
  unit: string
  urgency: 'low' | 'medium' | 'high'
  status: 'pending' | 'approved' | 'rejected'
  created_at: string
}

interface ProductionRequest {
  id: string
  item_name: string
  quantity_needed: number
  status: string
  created_at: string
}

type SubView = 'dashboard' | 'lines' | 'batches' | 'requests'

const ProductionPage = () => {
  const { userRole } = useAuth()
  const canModifyProduction = userRole === 'production_manager'

  const [lines, setLines] = useState<ProductionLine[]>([])
  const [batches, setBatches] = useState<Batch[]>([])
  const [requests, setRequests] = useState<MaterialRequest[]>([])
  const [productionOrders, setProductionOrders] = useState<ProductionRequest[]>([])
  
  const [loading, setLoading] = useState(true)

  // ✅ Navigation is now driven by the URL query params (set by the sidebar)
 const [searchParams, setSearchParams] = useSearchParams()
  const viewParam = searchParams.get('view')
  const modalParam = searchParams.get('modal')
  const subView: SubView = (
    viewParam === 'lines' || viewParam === 'batches' || viewParam === 'requests'
      ? viewParam
      : 'dashboard'
  )

  const isBatchModalOpen = modalParam === 'batch'
  const isLineModalOpen = modalParam === 'line'
  const isRequestModalOpen = modalParam === 'material'
  const isApprovalModalOpen = modalParam === 'approval'

  const openModal = (key: string) => {
    const p = new URLSearchParams(searchParams)
    p.set('view', viewParam || 'dashboard')
    p.set('modal', key)
    setSearchParams(p)
  }

  const closeModal = () => {
    const p = new URLSearchParams(searchParams)
    p.delete('modal')
    setSearchParams(p, { replace: true })
  }

  const fetchData = useCallback(async () => {
    try {
      const { data: linesData, error: linesError } = await supabase
        .from('production_lines')
        .select('*')
        .order('created_at', { ascending: false })

      if (linesError) throw linesError
      setLines(linesData || [])

      const { data: batchesData, error: batchesError } = await supabase
        .from('batches')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(50)

      if (batchesError) throw batchesError
      setBatches(batchesData || [])

      const { data: requestData, error: requestError } = await supabase
        .from('material_requests')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(10)

      if (requestError) console.error('Requests error:', requestError)
      setRequests(requestData || [])

      const { data: prodOrdersData, error: prodOrdersError } = await supabase
        .from('production_requests')
        .select('*')
        .eq('status', 'pending')
        .order('created_at', { ascending: false })
      
      if (prodOrdersError) console.error('Production orders error:', prodOrdersError)
      setProductionOrders(prodOrdersData || [])

    } catch (error) {
      console.error('Error fetching data:', error)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  // ✅ Helper function to auto-update line output and recalculate efficiency
  const updateLineOutput = async (lineId: string | null, quantity: number) => {
    if (!lineId) return

    try {
      const { data: lineData, error: fetchError } = await supabase
        .from('production_lines')
        .select('current_output, target_output')
        .eq('id', lineId)
        .single()

      if (fetchError) throw fetchError
      if (!lineData) return

      const newCurrentOutput = lineData.current_output + quantity
      const newEfficiency = lineData.target_output > 0 
        ? Math.min(100, Math.round((newCurrentOutput / lineData.target_output) * 100))
        : 0

      const { error: updateError } = await supabase
        .from('production_lines')
        .update({
          current_output: newCurrentOutput,
          efficiency: newEfficiency
        })
        .eq('id', lineId)

      if (updateError) throw updateError

      console.log(`✅ Line output updated: +${quantity} units, new efficiency: ${newEfficiency}%`)
    } catch (error) {
      console.error('Error updating line output:', error)
    }
  }

  const handleFulfillOrder = async (order: ProductionRequest) => {
    const qty = prompt(`How many units of ${order.item_name} did you produce?`, order.quantity_needed.toString())
    if (!qty) return

    try {
      const batchId = `REQ-${order.id.slice(0, 8)}`
      
      const { error: transferError } = await supabase.from('transfer_requests').insert({
        product_name: order.item_name,
        quantity: parseInt(qty),
        unit: 'boxes',
        status: 'pending',
        batch_id: batchId
      })
      if (transferError) throw transferError

      await supabase.from('production_requests').update({ status: 'fulfilled' }).eq('id', order.id)

      alert(`Sent ${qty} units to Warehouse!`)
      fetchData()
    } catch (error) {
      console.error(error)
      alert('Error sending to warehouse')
    }
  }

  const handleCompleteBatch = async (batchId: string) => {
    if (!confirm('Mark this batch as completed and send to quality check?')) {
      return
    }

    try {
      const { data: batchData, error: fetchError } = await supabase
        .from('batches')
        .select('*')
        .eq('id', batchId)
        .single()

      if (fetchError) throw fetchError
      if (!batchData) throw new Error('Batch not found')

      const { error: updateError } = await supabase
        .from('batches')
        .update({ 
          status: 'completed',
          quality_status: 'pending'
        })
        .eq('id', batchId)

      if (updateError) throw updateError

      await updateLineOutput(batchData.line_id, batchData.quantity)

      await fetchData()
      alert('Batch completed! Ready for quality check. Line output updated.')
    } catch (error) {
      console.error('Error completing batch:', error)
      alert('Failed to complete batch')
    }
  }

  const handleQualityCheck = async (batchId: string, qualityStatus: 'pass' | 'fail') => {
    if (!confirm(`Mark this batch as ${qualityStatus.toUpperCase()}?`)) {
      return
    }

    try {
      const { data: batchData } = await supabase
        .from('batches')
        .select('*')
        .eq('id', batchId)
        .single()

      if (!batchData) throw new Error('Batch not found')

      const { error: batchError } = await supabase
        .from('batches')
        .update({ 
          status: 'completed',
          quality_status: qualityStatus
        })
        .eq('id', batchId)

      if (batchError) throw batchError

      if (qualityStatus === 'pass' && batchData.quantity > 0) {
        const { error: transferError } = await supabase
          .from('transfer_requests')
          .insert({
            batch_id: batchId,
            product_name: batchData.product,
            quantity: batchData.quantity,
            unit: 'boxes',
            status: 'pending'
          })

        if (transferError) throw transferError

        alert(`Batch marked as ${qualityStatus.toUpperCase()}! Transfer request created for warehouse.`)
      } else {
        alert(`Batch marked as ${qualityStatus.toUpperCase()}!`)
      }

      await fetchData()
    } catch (error) {
      console.error('Error updating quality:', error)
      alert('Failed to update quality status')
    }
  }

  const handleSendToQualityCheck = async (batchId: string) => {
    if (!confirm('Send this batch for quality check?')) {
      return
    }

    try {
      const { error } = await supabase
        .from('batches')
        .update({ 
          status: 'quality_check',
          quality_status: 'pending'
        })
        .eq('id', batchId)

      if (error) throw error

      await fetchData()
      alert('Batch sent to quality check!')
    } catch (error) {
      console.error('Error sending to quality check:', error)
      alert('Failed to send to quality check')
    }
  }

  const handleBatchDisposition = async (batchId: string, disposition: 'rework' | 'scrap' | 'downgrade') => {
    if (!confirm(`Are you sure you want to mark this batch as ${disposition.toUpperCase()}?`)) {
      return
    }

    try {
      const dispositionValue: string = disposition
      let statusValue: string = ''
      let qualityStatusValue: string = ''

      if (disposition === 'rework') {
        statusValue = 'in_progress'
        qualityStatusValue = 'pending'
      } else if (disposition === 'scrap') {
        statusValue = 'completed'
        qualityStatusValue = 'fail'
      } else if (disposition === 'downgrade') {
        statusValue = 'completed'
        qualityStatusValue = 'pass'
      }

      const { error } = await supabase
        .from('batches')
        .update({ 
          disposition: dispositionValue,
          status: statusValue,
          quality_status: qualityStatusValue
        })
        .eq('id', batchId)

      if (error) {
        console.error('Supabase error:', error)
        throw error
      }

      await fetchData()
      alert(`Batch marked as ${disposition.toUpperCase()} successfully!`)
    } catch (error) {
      console.error('Error updating batch disposition:', error)
      alert('Failed to update batch disposition')
    }
  }

  // ✅ Calculations for Dashboard
  const unitsToday = batches.reduce((sum, b) => sum + b.quantity, 0)
  const completedBatches = batches.filter(b => b.status === 'completed' && b.quality_status === 'pass').length
  const failedBatches = batches.filter(b => b.status === 'completed' && b.quality_status === 'fail').length
  const totalBatches = batches.length
  const qualityPassRate = totalBatches > 0 ? Math.round((completedBatches / totalBatches) * 100) : 0
  const defectRate = totalBatches > 0 ? Math.round((failedBatches / totalBatches) * 100) : 0
  const avgEfficiency = lines.length > 0 && lines.filter(l => l.status === 'running').length > 0
    ? Math.round(lines.filter(l => l.status === 'running').reduce((sum, l) => sum + l.efficiency, 0) / lines.filter(l => l.status === 'running').length)
    : 0
  const linesActive = lines.filter(l => l.status === 'running').length

  const getLineName = (lineId: string | null) => {
    if (!lineId) return '-'
    const line = lines.find(l => l.id === lineId)
    return line ? line.name : '-'
  }

  const getStatusBadge = (status: string) => {
    const colors: Record<string, string> = {
      running: 'bg-green-100 text-green-700',
      maintenance: 'bg-yellow-100 text-yellow-700',
      stopped: 'bg-red-100 text-red-700',
      in_progress: 'bg-blue-100 text-blue-700',
      quality_check: 'bg-purple-100 text-purple-700',
      completed: 'bg-green-100 text-green-700',
    }
    return colors[status] || 'bg-gray-100 text-gray-700'
  }

  const getQualityBadge = (status: string) => {
    const colors: Record<string, string> = {
      pass: 'bg-green-100 text-green-700',
      fail: 'bg-red-100 text-red-700',
      pending: 'bg-gray-100 text-gray-700',
    }
    return colors[status] || 'bg-gray-100 text-gray-700'
  }

  const getDispositionBadge = (disposition: string | null | undefined) => {
    if (!disposition) return null
    const colors: Record<string, string> = {
      rework: 'bg-orange-100 text-orange-700',
      scrap: 'bg-red-100 text-red-700',
      downgrade: 'bg-yellow-100 text-yellow-700',
    }
    return colors[disposition] || 'bg-gray-100 text-gray-700'
  }

  // ✅ Render the Dashboard View
  const renderDashboard = () => (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="p-6 bg-white border border-gray-200 rounded-xl">
          <div className="flex items-center justify-between mb-3">
            <Activity className="w-10 h-10 text-blue-600" aria-hidden="true" />
          </div>
          <p className="text-sm text-gray-500">Units Today</p>
          <p className="text-2xl font-bold text-gray-900">{unitsToday.toLocaleString()}</p>
        </div>

        <div className="p-6 bg-white border border-gray-200 rounded-xl">
          <div className="flex items-center justify-between mb-3">
            <CheckCircle className="w-10 h-10 text-green-600" aria-hidden="true" />
          </div>
          <p className="text-sm text-gray-500">Quality Pass Rate</p>
          <p className="text-2xl font-bold text-gray-900">{qualityPassRate}%</p>
        </div>

        <div className="p-6 bg-white border border-gray-200 rounded-xl">
          <div className="flex items-center justify-between mb-3">
            <TrendingUp className="w-10 h-10 text-purple-600" aria-hidden="true" />
          </div>
          <p className="text-sm text-gray-500">Avg Efficiency</p>
          <p className="text-2xl font-bold text-gray-900">{avgEfficiency}%</p>
        </div>

        <div className="p-6 bg-white border border-gray-200 rounded-xl">
          <div className="flex items-center justify-between mb-3">
            <Zap className="w-10 h-10 text-orange-600" aria-hidden="true" />
          </div>
          <p className="text-sm text-gray-500">Lines Active</p>
          <p className="text-2xl font-bold text-gray-900">{linesActive}/{lines.length}</p>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Bar Chart: Line Efficiency */}
        <div className="bg-white border border-gray-200 rounded-xl p-6">
          <div className="flex items-center gap-2 mb-6">
            <BarChart3 className="w-5 h-5 text-blue-600" />
            <h3 className="text-lg font-semibold text-gray-900">Line Efficiency Comparison</h3>
          </div>
          
          {lineEfficiencyData.length === 0 ? (
            <p className="text-gray-500 text-center py-8">No running lines to display</p>
          ) : (
            <div className="space-y-4">
              {lineEfficiencyData.map((line, index) => (
                <div key={index}>
                  <div className="flex justify-between text-sm mb-1">
                    <span className="font-medium text-gray-700">{line.name}</span>
                    <span className="font-bold text-gray-900">{line.efficiency}%</span>
                  </div>
                  <div className="w-full bg-gray-200 rounded-full h-3">
                    <div 
                      className="bg-gradient-to-r from-blue-500 to-blue-600 h-3 rounded-full transition-all duration-500"
                      style={{ width: `${line.efficiency}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Donut Chart: Quality Distribution */}
        <div className="bg-white border border-gray-200 rounded-xl p-6">
          <div className="flex items-center gap-2 mb-6">
            <PieChart className="w-5 h-5 text-green-600" />
            <h3 className="text-lg font-semibold text-gray-900">Quality Distribution</h3>
          </div>
          
          {totalQuality === 0 ? (
            <p className="text-gray-500 text-center py-8">No batch data available</p>
          ) : (
            <div className="flex items-center justify-center gap-8">
              {/* SVG Donut Chart */}
              <svg width="160" height="160" viewBox="0 0 160 160">
                {qualityData.map((item, index) => {
                  const percent = (item.value / totalQuality) * 100
                  const dashArray = `${percent} ${100 - percent}`
                  const dashOffset = -cumulativePercent
                  cumulativePercent += percent
                  
                  return (
                    <circle
                      key={index}
                      cx="80"
                      cy="80"
                      r="60"
                      fill="none"
                      stroke={item.color}
                      strokeWidth="30"
                      strokeDasharray={dashArray}
                      strokeDashoffset={dashOffset}
                      transform="rotate(-90 80 80)"
                    />
                  )
                })}
                <text x="80" y="75" textAnchor="middle" className="text-2xl font-bold" fill="#1f2937">
                  {totalQuality}
                </text>
                <text x="80" y="95" textAnchor="middle" className="text-xs" fill="#6b7280">
                  Total Batches
                </text>
              </svg>
              
              {/* Legend */}
              <div className="space-y-3">
                {qualityData.map((item, index) => (
                  <div key={index} className="flex items-center gap-2">
                    <div className="w-3 h-3 rounded-full" style={{ backgroundColor: item.color }} />
                    <span className="text-sm text-gray-700">{item.label}: {item.value}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Urgent Production Requests */}
      {productionOrders.length > 0 && (
        <div className="bg-orange-50 border border-orange-200 rounded-xl p-6">
          <h2 className="text-lg font-bold text-orange-800 flex items-center gap-2 mb-4">
            <Factory className="w-5 h-5" /> Urgent Production Requests ({productionOrders.length})
          </h2>
          <p className="text-sm text-orange-700 mb-4">The Warehouse has requested these items due to low stock.</p>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {productionOrders.map(order => (
              <div key={order.id} className="bg-white p-4 rounded-lg border border-orange-100 shadow-sm flex justify-between items-center">
                <div>
                  <p className="font-bold text-gray-900">{order.item_name}</p>
                  <p className="text-sm text-gray-600">Need: {order.quantity_needed} units</p>
                </div>
                <button 
                  onClick={() => handleFulfillOrder(order)}
                  className="px-3 py-1.5 bg-orange-600 text-white rounded-lg hover:bg-orange-700 text-sm font-medium"
                >
                  Produce & Send
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Recent Activity Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white border border-gray-200 rounded-xl p-6">
          <div className="flex items-center gap-2 mb-4">
            <Clock className="w-5 h-5 text-blue-600" />
            <h3 className="text-lg font-semibold text-gray-900">Recent Batches</h3>
          </div>
          <div className="space-y-3">
            {batches.slice(0, 5).map(batch => (
              <div key={batch.id} className="flex items-center justify-between p-3 bg-gray-50 rounded-lg">
                <div>
                  <p className="text-sm font-medium text-gray-900">{batch.product}</p>
                  <p className="text-xs text-gray-500">{batch.batch_id} • {getLineName(batch.line_id)}</p>
                </div>
                <span className={`px-2 py-1 text-xs font-medium rounded-full ${getStatusBadge(batch.status)}`}>
                  {batch.status.replace('_', ' ')}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-gray-200 rounded-xl p-6">
          <div className="flex items-center gap-2 mb-4">
            <Target className="w-5 h-5 text-purple-600" />
            <h3 className="text-lg font-semibold text-gray-900">Line Status</h3>
          </div>
          <div className="space-y-3">
            {lines.map(line => (
              <div key={line.id} className="flex items-center justify-between p-3 bg-gray-50 rounded-lg">
                <div>
                  <p className="text-sm font-medium text-gray-900">{line.name}</p>
                  <p className="text-xs text-gray-500">{line.product_type}</p>
                </div>
                <span className={`px-2 py-1 text-xs font-medium rounded-full ${getStatusBadge(line.status)}`}>
                  {line.status}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-gray-200 rounded-xl p-6">
          <div className="flex items-center gap-2 mb-4">
            <Award className="w-5 h-5 text-green-600" />
            <h3 className="text-lg font-semibold text-gray-900">Quality Metrics</h3>
          </div>
          <div className="space-y-4">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm text-gray-600">Pass Rate</span>
                <span className="text-lg font-bold text-green-600">{qualityPassRate}%</span>
              </div>
              <div className="w-full bg-gray-200 rounded-full h-3">
                <div className="bg-green-600 h-3 rounded-full" style={{ width: `${qualityPassRate}%` }} />
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm text-gray-600">Defect Rate</span>
                <span className="text-lg font-bold text-red-600">{defectRate}%</span>
              </div>
              <div className="w-full bg-gray-200 rounded-full h-3">
                <div className="bg-red-600 h-3 rounded-full" style={{ width: `${defectRate}%` }} />
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm text-gray-600">Avg Efficiency</span>
                <span className="text-lg font-bold text-blue-600">{avgEfficiency}%</span>
              </div>
              <div className="w-full bg-gray-200 rounded-full h-3">
                <div className="bg-blue-600 h-3 rounded-full" style={{ width: `${avgEfficiency}%` }} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )

  // ✅ Render the Production Lines View
  const renderLines = () => (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-bold text-gray-900">Production Lines Status</h2>
        {canModifyProduction && (
          <button 
            onClick={() => openModal('line')}
            className="flex items-center px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700"
          >
            <Plus className="w-4 h-4 mr-2" /> Add Line
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {loading ? (
          <div className="col-span-2 p-8 text-center text-gray-500">Loading...</div>
        ) : lines.length === 0 ? (
          <div className="col-span-2 p-8 text-center text-gray-500">No production lines yet</div>
        ) : (
          lines.map((line) => {
            const calculatedEfficiency = line.target_output > 0 
              ? Math.min(100, Math.round((line.current_output / line.target_output) * 100))
              : 0
            const outputPercentage = line.target_output > 0 
              ? (line.current_output / line.target_output) * 100 
              : 0

            return (
              <div key={line.id} className="p-6 border border-gray-200 rounded-xl bg-white">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h3 className="font-semibold text-gray-900 text-lg">{line.name}</h3>
                    <p className="text-sm text-gray-500">{line.product_type}</p>
                  </div>
                  <span className={`px-3 py-1 text-xs font-medium rounded-full ${getStatusBadge(line.status)}`}>
                    {line.status.charAt(0).toUpperCase() + line.status.slice(1)}
                  </span>
                </div>

                {line.status === 'running' ? (
                  <>
                    <div className="mb-4">
                      <div className="flex items-center justify-between text-sm mb-2">
                        <span className="text-gray-600">Efficiency (Auto)</span>
                        <span className="font-bold text-gray-900">{calculatedEfficiency}%</span>
                      </div>
                      <div className="w-full bg-gray-200 rounded-full h-3">
                        <div className="bg-blue-600 h-3 rounded-full transition-all" style={{ width: `${calculatedEfficiency}%` }} />
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-sm mb-2">
                        <span className="text-gray-600">Output vs Target</span>
                        <span className="font-bold text-gray-900">{line.current_output}/{line.target_output}</span>
                      </div>
                      <div className="w-full bg-gray-200 rounded-full h-3">
                        <div className="bg-green-600 h-3 rounded-full transition-all" style={{ width: `${Math.min(100, outputPercentage)}%` }} />
                      </div>
                    </div>
                  </>
                ) : (
                  <p className="text-sm text-gray-500 italic">Line is currently {line.status}</p>
                )}
              </div>
            )
          })
        )}
      </div>
    </div>
  )

  // ✅ Render the Batches View
  const renderBatches = () => (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-bold text-gray-900">Recent Batches</h2>
        {canModifyProduction && (
          <button 
            onClick={() => openModal('batch')}
            className="flex items-center px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700"
          >
            <Package className="w-4 h-4 mr-2" /> New Batch
          </button>
        )}
      </div>

      <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Batch ID</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Product</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Quantity</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Line</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Status</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Quality</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Disposition</th>
                {canModifyProduction && (
                  <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Actions</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {loading ? (
                <tr><td colSpan={canModifyProduction ? 8 : 7} className="px-6 py-8 text-center text-gray-500">Loading...</td></tr>
              ) : batches.length === 0 ? (
                <tr><td colSpan={canModifyProduction ? 8 : 7} className="px-6 py-8 text-center text-gray-500">No batches yet</td></tr>
              ) : (
                batches.map((batch) => (
                  <tr key={batch.id} className="hover:bg-gray-50">
                    <td className="px-6 py-4 text-sm font-medium text-gray-900">{batch.batch_id}</td>
                    <td className="px-6 py-4 text-sm text-gray-600">{batch.product}</td>
                    <td className="px-6 py-4 text-sm text-gray-600">{batch.quantity}</td>
                    <td className="px-6 py-4 text-sm text-gray-600">{getLineName(batch.line_id)}</td>
                    <td className="px-6 py-4">
                      <span className={`px-2.5 py-1 text-xs font-medium rounded-full ${getStatusBadge(batch.status)}`}>
                        {batch.status.replace('_', ' ').charAt(0).toUpperCase() + batch.status.replace('_', ' ').slice(1)}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <span className={`px-2.5 py-1 text-xs font-medium rounded-full ${getQualityBadge(batch.quality_status)}`}>
                        {batch.quality_status.charAt(0).toUpperCase() + batch.quality_status.slice(1)}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      {batch.disposition ? (
                        <span className={`px-2.5 py-1 text-xs font-medium rounded-full ${getDispositionBadge(batch.disposition)}`}>
                          {batch.disposition.charAt(0).toUpperCase() + batch.disposition.slice(1)}
                        </span>
                      ) : (
                        <span className="text-xs text-gray-400">-</span>
                      )}
                    </td>
                    {canModifyProduction && (
                      <td className="px-6 py-4">
                        {batch.status === 'in_progress' && !batch.disposition && (
                          <button
                            onClick={() => handleCompleteBatch(batch.id)}
                            aria-label={`Complete batch ${batch.batch_id} and send to quality check`}
                            className="px-2 py-1 text-xs font-medium text-blue-600 bg-blue-50 hover:bg-blue-100 rounded"
                          >
                            Complete & QC
                          </button>
                        )}

                        {batch.status === 'completed' && batch.quality_status === 'pending' && !batch.disposition && (
                          <div className="flex gap-1">
                            <button
                              onClick={() => handleQualityCheck(batch.id, 'pass')}
                              aria-label={`Mark batch ${batch.batch_id} as passed`}
                              className="px-2 py-1 text-xs font-medium text-green-600 bg-green-50 hover:bg-green-100 rounded"
                            >
                              Pass
                            </button>
                            <button
                              onClick={() => handleQualityCheck(batch.id, 'fail')}
                              aria-label={`Mark batch ${batch.batch_id} as failed`}
                              className="px-2 py-1 text-xs font-medium text-red-600 bg-red-50 hover:bg-red-100 rounded"
                            >
                              Fail
                            </button>
                          </div>
                        )}

                        {batch.status === 'completed' && batch.quality_status === 'fail' && !batch.disposition && (
                          <div className="flex gap-1">
                            <button
                              onClick={() => handleBatchDisposition(batch.id, 'rework')}
                              aria-label={`Mark batch ${batch.batch_id} for rework`}
                              className="p-1 text-orange-600 hover:bg-orange-50 rounded"
                              title="Rework"
                            >
                              <RefreshCw className="w-4 h-4" aria-hidden="true" />
                            </button>
                            <button
                              onClick={() => handleBatchDisposition(batch.id, 'scrap')}
                              aria-label={`Mark batch ${batch.batch_id} as scrap`}
                              className="p-1 text-red-600 hover:bg-red-50 rounded"
                              title="Scrap"
                            >
                              <Trash2 className="w-4 h-4" aria-hidden="true" />
                            </button>
                            <button
                              onClick={() => handleBatchDisposition(batch.id, 'downgrade')}
                              aria-label={`Mark batch ${batch.batch_id} as downgrade`}
                              className="p-1 text-yellow-600 hover:bg-yellow-50 rounded"
                              title="Downgrade"
                            >
                              <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                            </button>
                          </div>
                        )}

                        {batch.disposition === 'rework' && batch.status === 'in_progress' && (
                          <button
                            onClick={() => handleSendToQualityCheck(batch.id)}
                            aria-label={`Send reworked batch ${batch.batch_id} to quality check`}
                            className="px-2 py-1 text-xs font-medium text-blue-600 bg-blue-50 hover:bg-blue-100 rounded"
                          >
                            Send to QC
                          </button>
                        )}

                        {batch.disposition === 'rework' && batch.status === 'quality_check' && (
                          <div className="flex gap-1">
                            <button
                              onClick={() => handleQualityCheck(batch.id, 'pass')}
                              aria-label={`Mark reworked batch ${batch.batch_id} as passed`}
                              className="px-2 py-1 text-xs font-medium text-green-600 bg-green-50 hover:bg-green-100 rounded"
                            >
                              Pass
                            </button>
                            <button
                              onClick={() => handleQualityCheck(batch.id, 'fail')}
                              aria-label={`Mark reworked batch ${batch.batch_id} as failed`}
                              className="px-2 py-1 text-xs font-medium text-red-600 bg-red-50 hover:bg-red-100 rounded"
                            >
                              Fail
                            </button>
                          </div>
                        )}

                        {(batch.disposition === 'scrap' || batch.disposition === 'downgrade') && (
                          <span className="text-xs text-gray-400">Processed</span>
                        )}
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )

  // ✅ Render the Requests View
  const renderRequests = () => (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-bold text-gray-900">My Material Requests</h2>
        {canModifyProduction && (
          <div className="flex gap-2">
            <button 
              onClick={() => openModal('material')}
              className="flex items-center px-4 py-2 text-sm font-medium text-white bg-green-600 rounded-lg hover:bg-green-700"
            >
              <Send className="w-4 h-4 mr-2" /> Request Materials
            </button>
            <button 
              onClick={() => openModal('approval')}
              className="flex items-center px-4 py-2 text-sm font-medium text-white bg-purple-600 rounded-lg hover:bg-purple-700"
            >
              Request Executive Approval
            </button>
          </div>
        )}
      </div>

      {/* Urgent Production Requests */}
      {productionOrders.length > 0 && (
        <div className="bg-orange-50 border border-orange-200 rounded-xl p-6">
          <h3 className="text-lg font-bold text-orange-800 flex items-center gap-2 mb-4">
            <Factory className="w-5 h-5" /> Urgent Production Requests ({productionOrders.length})
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {productionOrders.map(order => (
              <div key={order.id} className="bg-white p-4 rounded-lg border border-orange-100 shadow-sm flex justify-between items-center">
                <div>
                  <p className="font-bold text-gray-900">{order.item_name}</p>
                  <p className="text-sm text-gray-600">Need: {order.quantity_needed} units</p>
                </div>
                <button 
                  onClick={() => handleFulfillOrder(order)}
                  className="px-3 py-1.5 bg-orange-600 text-white rounded-lg hover:bg-orange-700 text-sm font-medium"
                >
                  Produce & Send
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Material Requests Table */}
      <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Material</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Quantity</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Urgency</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {requests.length === 0 ? (
                <tr><td colSpan={4} className="px-6 py-8 text-center text-gray-500">No recent requests</td></tr>
              ) : (
                requests.map((req) => (
                  <tr key={req.id} className="hover:bg-gray-50">
                    <td className="px-6 py-4 text-sm font-medium text-gray-900">{req.material_name}</td>
                    <td className="px-6 py-4 text-sm text-gray-600">{req.quantity} {req.unit}</td>
                    <td className="px-6 py-4">
                      <span className={`px-2.5 py-1 text-xs font-medium rounded-full ${
                        req.urgency === 'high' ? 'bg-red-100 text-red-700' : 
                        req.urgency === 'medium' ? 'bg-yellow-100 text-yellow-700' : 'bg-gray-100 text-gray-700'
                      }`}>
                        {req.urgency.charAt(0).toUpperCase() + req.urgency.slice(1)}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <span className={`px-2.5 py-1 text-xs font-medium rounded-full ${
                        req.status === 'approved' ? 'bg-green-100 text-green-700' : 
                        req.status === 'rejected' ? 'bg-red-100 text-red-700' : 'bg-blue-100 text-blue-700'
                      }`}>
                        {req.status.charAt(0).toUpperCase() + req.status.slice(1)}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )

  // ✅ Chart data computed here so renderDashboard can use it
  const lineEfficiencyData = lines
    .filter(l => l.status === 'running')
    .map(l => ({
      name: l.name,
      efficiency: l.target_output > 0 ? Math.min(100, Math.round((l.current_output / l.target_output) * 100)) : 0
    }))

  const qualityData = [
    { label: 'Pass', value: completedBatches, color: '#10b981' },
    { label: 'Fail', value: failedBatches, color: '#ef4444' },
    { label: 'Pending', value: batches.filter(b => b.quality_status === 'pending').length, color: '#6b7280' }
  ]
  const totalQuality = qualityData.reduce((sum, item) => sum + item.value, 0)
  let cumulativePercent = 0

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-gray-900">Production</h1>
        <p className="mt-1 text-sm text-gray-500">Manufacturing operations and quality control</p>
      </div>

      {/* ✅ Top tab bar REMOVED — navigation is now handled entirely by the sidebar */}

      {/* Render Active Sub-view */}
      {subView === 'dashboard' && renderDashboard()}
      {subView === 'lines' && renderLines()}
      {subView === 'batches' && renderBatches()}
      {subView === 'requests' && renderRequests()}

      {/* Modals — controlled by the "modal" query param */}
      <AddBatchModal
        isOpen={isBatchModalOpen}
        onClose={closeModal}
        onBatchAdded={fetchData}
      />
      <AddProductionLineModal
        isOpen={isLineModalOpen}
        onClose={closeModal}
        onLineAdded={fetchData}
      />
      <RequestMaterialModal
        isOpen={isRequestModalOpen}
        onClose={closeModal}
        onRequestAdded={fetchData}
      />
      <RequestApprovalModal
        isOpen={isApprovalModalOpen}
        onClose={closeModal}
        onSuccess={() => console.log('Request sent')}
      />
    </div>
  )
}

export default ProductionPage